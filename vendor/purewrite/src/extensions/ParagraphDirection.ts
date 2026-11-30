import { Extension } from '@tiptap/core';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';

/**
 * Per-block direction for mixed RTL/LTR documents.
 *
 * Every text block — and every container that draws its own decoration, a list
 * or a quote — gets an explicit `dir`, resolved from its own text
 * (`blockDirection`): a direction mark at its start if it has one, else the
 * way most of its words run, else its first strong character. A block with
 * nothing to detect from — an empty paragraph right after Enter, or a line of
 * digits/punctuation — inherits the direction of the block above it; at the
 * top of the document it falls back to `defaultDirection` (the UI language's
 * direction: RTL for a Hebrew UI, LTR otherwise).
 *
 * The block the caret is in keeps the direction it had when the caret came
 * into it. Counting words while they are being typed would flip the line from
 * side to side mid-sentence — "React" makes it LTR, two Hebrew words later it
 * is RTL — so the count is redone only once the caret leaves the block. A new
 * paragraph therefore starts in the direction of the one above it, and a
 * Hebrew sentence that opens with an English word stays right to left while it
 * is being written. Adding or removing a direction mark applies at once.
 *
 * Active only in 'auto' mode — a forced 'rtl'/'ltr' document sets the direction
 * on the editor container instead, and this extension stays out of the way.
 */

export type Dir = 'rtl' | 'ltr';

/** RIGHT-TO-LEFT MARK and LEFT-TO-RIGHT MARK: invisible, and every bidi-aware viewer honours them. */
export const RLM = '‏';
export const LRM = '‎';
const LEADING_MARKS = /^(\s*)([‎‏]+)/;

// Only letters count as strong: combining marks, digits, punctuation and emoji
// are neutral, so a block made only of them inherits instead of resolving.
const FIRST_LETTER = /\p{L}/u;
export const RTL_LETTER = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u;

/** Direction of the first strong character, or null if the text has none. */
export function firstStrongDirection(text: string): Dir | null {
    const match = FIRST_LETTER.exec(text);
    if (!match) return null;
    return RTL_LETTER.test(match[0]) ? 'rtl' : 'ltr';
}

/** The direction a mark at the start of the text asks for, or null. */
export function markDirection(text: string): Dir | null {
    const match = LEADING_MARKS.exec(text);
    if (!match) return null;
    // The last one wins, as the bidi algorithm reads them.
    return match[2].endsWith(RLM) ? 'rtl' : 'ltr';
}

/** Where the leading marks are: [offset, length], or null. */
export function leadingMarks(text: string): [number, number] | null {
    const match = LEADING_MARKS.exec(text);
    return match ? [match[1].length, match[2].length] : null;
}

// Not words of the sentence: inline code, link targets, tags and addresses.
// "פקודת `git commit --amend`" is a Hebrew sentence, however many English
// words its code has.
const NOT_PROSE = /`[^`\n]*`|\]\([^)\n]*\)|<[^>\n]*>|\b(?:https?|ftp|mailto|file):\S+|\bwww\.\S+/g;

/**
 * The direction a block's text runs: a leading direction mark, else the way at
 * least two thirds of its words run, else its first strong character; null
 * when it has no letters at all. A word is what sits between spaces, so
 * "README.md" or "ה-React" count once, by their first letter.
 */
export function blockDirection(text: string): Dir | null {
    const marked = markDirection(text);
    if (marked) return marked;
    const prose = text.replace(NOT_PROSE, ' ');
    let rtl = 0;
    let ltr = 0;
    for (const word of prose.split(/\s+/)) {
        const dir = firstStrongDirection(word);
        if (dir === 'rtl') rtl++;
        else if (dir === 'ltr') ltr++;
    }
    const total = rtl + ltr;
    if (total === 0) return firstStrongDirection(text);
    if (rtl * 3 >= total * 2) return 'rtl';
    if (ltr * 3 >= total * 2) return 'ltr';
    return firstStrongDirection(prose);
}

/** A node's words, block by block, without the text of inline code. */
function proseOf(node: PMNode): string {
    let out = '';
    node.descendants((child) => {
        if (child.isText) out += child.marks.some((m) => m.type.name === 'code') ? ' ' : child.text;
        else out += ' ';
        return true;
    });
    return out;
}

/** The direction a node's own text gives it, before inheritance and the caret. */
export function nodeDirection(node: PMNode): Dir | null {
    const prose = proseOf(node);
    return markDirection(prose.trimStart()) ?? blockDirection(prose) ?? firstStrongDirection(node.textContent);
}

// Stamp the direction on the CONTAINER itself so it resolves from its
// children's text. These wrap text blocks rather than being ones, so they'd
// otherwise never be stamped — and their decoration (a list's marker and
// indent, a quote's rule and padding) is drawn on the container, following the
// container's own direction. Setting it on the inner <p> alone leaves the rule
// on the wrong side of a Hebrew quote and the bullets on the wrong side of a
// Hebrew list. A table is the same case: which side its first column sits on
// follows the table's direction, not any one cell's. Its cells still resolve
// their own, so an English cell in a Hebrew table stays aligned correctly. A
// footnote's label sits in its start margin, so it is the same case again.
const CONTAINERS = new Set(['bulletList', 'orderedList', 'taskList', 'blockquote', 'table', 'footnoteDefinition']);
// Paragraphs inside these take the container's direction; giving them their
// own dir would hide their text from the container's detection and push its
// marker or rule to the wrong side.
const INHERITING = new Set(['listItem', 'taskItem', 'blockquote', 'footnoteDefinition']);

/** Whether the node carries a direction of its own. Code blocks stay LTR. */
function isUnit(node: PMNode, parent: PMNode | null): boolean {
    if (CONTAINERS.has(node.type.name)) return true;
    return node.isTextblock && node.type.name !== 'codeBlock' && !INHERITING.has(parent?.type.name ?? '');
}

/** The positions of the units around `pos`, outermost first. */
function unitsAround(doc: PMNode, pos: number): number[] {
    const $pos = doc.resolve(pos);
    const out: number[] = [];
    for (let d = 1; d <= $pos.depth; d++) {
        if (isUnit($pos.node(d), $pos.node(d - 1))) out.push($pos.before(d));
    }
    return out;
}

/** Every unit's direction, in document order; `frozen` ones keep theirs unless a mark says otherwise. */
function resolveAll(doc: PMNode, defaultDirection: Dir, frozen: Map<number, Dir>): Map<number, Dir> {
    const dirs = new Map<number, Dir>();
    let inherited = defaultDirection;
    doc.descendants((node, pos, parent) => {
        if (!isUnit(node, parent)) return;
        const marked = markDirection(proseOf(node).trimStart());
        const dir = marked ?? frozen.get(pos) ?? nodeDirection(node) ?? inherited;
        inherited = dir;
        dirs.set(pos, dir);
    });
    return dirs;
}

interface DirectionState {
    /** The caret's units and the direction each had when the caret came in. */
    frozen: Map<number, Dir>;
    dirs: Map<number, Dir>;
    decorations: DecorationSet;
}

const EMPTY: DirectionState = { frozen: new Map(), dirs: new Map(), decorations: DecorationSet.empty };

export const paragraphDirectionKey = new PluginKey<DirectionState>('paragraphDirection');
/** Meta that drops what the caret froze, so a changed mark shows at once. */
const RESET = 'autoDirectionUpdate';

interface ParagraphDirectionStorage {
    autoDirection: boolean;
    defaultDirection: Dir;
}

function build(state: EditorState, storage: ParagraphDirectionStorage, keep: Map<number, Dir>): DirectionState {
    const { doc } = state;
    const around = unitsAround(doc, state.selection.head);
    const frozen = new Map<number, Dir>();
    for (const pos of around) if (keep.has(pos)) frozen.set(pos, keep.get(pos)!);
    const dirs = resolveAll(doc, storage.defaultDirection === 'rtl' ? 'rtl' : 'ltr', frozen);
    // A unit the caret has just come into is frozen as it shows now.
    for (const pos of around) if (!frozen.has(pos) && dirs.has(pos)) frozen.set(pos, dirs.get(pos)!);
    const decorations: Decoration[] = [];
    for (const [pos, dir] of dirs) {
        const node = doc.nodeAt(pos);
        if (node) decorations.push(Decoration.node(pos, pos + node.nodeSize, { dir }));
    }
    return { frozen, dirs, decorations: DecorationSet.create(doc, decorations) };
}

/** The innermost unit around the caret and the first text block in it, where a mark goes. */
function caretUnit(state: EditorState): { unit: number; textblock: number; node: PMNode } | null {
    const around = unitsAround(state.doc, state.selection.head);
    const unit = around[around.length - 1];
    if (unit === undefined) return null;
    const node = state.doc.nodeAt(unit)!;
    if (node.isTextblock) return { unit, textblock: unit, node };
    let found: { pos: number; node: PMNode } | null = null;
    node.descendants((child, offset) => {
        if (found) return false;
        if (child.isTextblock) {
            found = { pos: unit + 1 + offset, node: child };
            return false;
        }
        return true;
    });
    const first = found as { pos: number; node: PMNode } | null;
    return first ? { unit, textblock: first.pos, node: first.node } : null;
}

/** 'rtl'/'ltr' when the caret's block was set by hand, 'auto' when it follows its text, null when it has none. */
export function caretDirectionSetting(state: EditorState): Dir | 'auto' | null {
    const target = caretUnit(state);
    if (!target) return null;
    return markDirection(target.node.textContent) ?? 'auto';
}

export const ParagraphDirection = Extension.create<Record<string, never>, ParagraphDirectionStorage>({
    name: 'paragraphDirection',

    addStorage() {
        return {
            autoDirection: true,
            defaultDirection: 'ltr',
        };
    },

    // PureWrite has no Format menu: the shortcut lives here, beside the
    // toolbar button. ⌘⇧D is free in tiptap's own keymaps and in the app's.
    addKeyboardShortcuts() {
        return {
            'Mod-Shift-d': () => this.storage.autoDirection && this.editor.commands.toggleBlockDirection(),
        };
    },

    addCommands() {
        return {
            setAutoDirection: (enabled: boolean) => ({ tr, dispatch }) => {
                this.storage.autoDirection = enabled;
                if (dispatch) {
                    dispatch(tr.setMeta(RESET, true));
                }
                return true;
            },
            // Direction for a block that has no previous block to inherit from
            // (i.e. the first block of the document).
            setDefaultDirection: (direction: Dir) => ({ tr, dispatch }) => {
                this.storage.defaultDirection = direction;
                if (dispatch) {
                    dispatch(tr.setMeta(RESET, true));
                }
                return true;
            },
            // Flips the caret's block by hand: a block that follows its text
            // gets the mark for the other side; one already set by hand goes
            // back to following its text. The mark is a character of the file,
            // so the choice is saved, and other editors show it the same way.
            toggleBlockDirection: () => ({ state, tr, dispatch }) => {
                const target = caretUnit(state);
                if (!target) return false;
                if (dispatch) {
                    const start = target.textblock + 1;
                    const existing = leadingMarks(target.node.textContent);
                    if (existing) {
                        tr.delete(start + existing[0], start + existing[0] + existing[1]);
                    } else {
                        const shown = paragraphDirectionKey.getState(state)?.dirs.get(target.unit)
                            ?? nodeDirection(state.doc.nodeAt(target.unit)!)
                            ?? this.storage.defaultDirection;
                        // Bare, not in the marks of the text it precedes: inside
                        // `**…**` it would no longer open the line in the file.
                        tr.insert(start, state.schema.text(shown === 'rtl' ? LRM : RLM));
                    }
                    dispatch(tr.setMeta(RESET, true));
                }
                return true;
            },
        };
    },

    addProseMirrorPlugins() {
        const storage = this.storage;
        return [
            new Plugin<DirectionState>({
                key: paragraphDirectionKey,
                state: {
                    init: (_config, state) => (storage.autoDirection ? build(state, storage, new Map()) : EMPTY),
                    apply: (tr, previous, _old, state) => {
                        if (!storage.autoDirection) return EMPTY;
                        const reset = Boolean(tr.getMeta(RESET));
                        const keep = new Map<number, Dir>();
                        if (!reset) {
                            for (const [pos, dir] of previous.frozen) {
                                const mapped = tr.mapping.mapResult(pos, 1);
                                if (!mapped.deleted) keep.set(mapped.pos, dir);
                            }
                        }
                        // Only the caret moved, and within the same blocks: nothing to redo.
                        if (!tr.docChanged && !reset && previous !== EMPTY) {
                            const around = unitsAround(state.doc, state.selection.head);
                            if (around.length === previous.frozen.size && around.every((p) => previous.frozen.has(p))) {
                                return previous;
                            }
                        }
                        return build(state, storage, keep);
                    },
                },
                props: {
                    decorations: (state) => paragraphDirectionKey.getState(state)?.decorations ?? DecorationSet.empty,
                },
            }),
        ];
    },
});

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        paragraphDirection: {
            setAutoDirection: (enabled: boolean) => ReturnType;
            setDefaultDirection: (direction: 'rtl' | 'ltr') => ReturnType;
            toggleBlockDirection: () => ReturnType;
        }
    }
}
