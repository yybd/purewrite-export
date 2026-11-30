import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

/**
 * How deep a first-line indent is, where the writing has its own rule.
 *
 * A Chinese paragraph opens two characters in, a Japanese one a single
 * character; the 1.5em of a Latin or Hebrew book is neither. And every such
 * paragraph is indented, the first under a heading too, where a Western book
 * leaves that one flush. The paragraph's
 * own letters decide, so a document in two languages indents each paragraph
 * its own way. Null leaves the default.
 */
export type IndentChars = 1 | 2;

const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
// A run of letters of any other script: one word, as a Han character is one.
const UNIT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\P{L}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;

export function indentChars(text: string): IndentChars | null {
    let units = 0;
    let han = 0;
    let kana = 0;
    // Counted as words, not letters: "我用 PureWrite 写作" is a Chinese
    // sentence with one English word in it, not mostly English.
    for (const [unit] of text.matchAll(UNIT)) {
        units++;
        if (HAN.test(unit)) han++;
        else if (KANA.test(unit)) kana++;
    }
    if (units === 0 || (han + kana) * 2 < units) return null;
    // Kana is only Japanese; Han alone is read as Chinese.
    return kana > 0 ? 1 : 2;
}

const key = new PluginKey<DecorationSet>('cjkIndent');

function decorate(doc: PMNode): DecorationSet {
    const decorations: Decoration[] = [];
    // The indent is drawn on the document's own paragraphs only (index.css).
    doc.forEach((node, pos) => {
        if (node.type.name !== 'paragraph') return;
        const chars = indentChars(node.textContent);
        if (chars) decorations.push(Decoration.node(pos, pos + node.nodeSize, { 'data-indent': String(chars) }));
    });
    return DecorationSet.create(doc, decorations);
}

/** Marks each paragraph that has a rule of its own; the stylesheet does the rest, and only with the indent on. */
export const CjkIndent = Extension.create({
    name: 'cjkIndent',

    addProseMirrorPlugins() {
        return [
            new Plugin<DecorationSet>({
                key,
                state: {
                    init: (_config, state) => decorate(state.doc),
                    apply: (tr, value) => (tr.docChanged ? decorate(tr.doc) : value),
                },
                props: {
                    decorations: (state) => key.getState(state),
                },
            }),
        ];
    },
});
