import React, { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Editor, mergeAttributes, Node as TiptapNode } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  createEditor as createLexicalEditor,
} from 'lexical';
import { registerRichText } from '@lexical/rich-text';
import { createEmptyHistoryState, registerHistory } from '@lexical/history';
import Quill from 'quill';
import { Bold, ClassicEditor, Essentials, Italic, Paragraph } from 'ckeditor5';
import { createEditor as createSlateEditor, type Descendant } from 'slate';
import { Editable, type RenderLeafProps, Slate, withReact } from 'slate-react';

declare global {
  interface Window {
    __REAL_EDITORS_READY__?: boolean;
    __REAL_EDITORS_ERROR__?: string;
    __REAL_EDITORS__?: {
      tiptap: {
        getText: () => string;
        getHTML: () => string;
        getJSON: () => unknown;
      };
      tiptapYougile: {
        getText: () => string;
        getHTML: () => string;
        getJSON: () => unknown;
      };
      lexical: {
        getText: () => string;
        getLeaves: () => Array<{ text: string; format: number }>;
      };
      quill: {
        getText: () => string;
        getOps: () => unknown[];
      };
      ckeditor5: {
        getData: () => string;
      };
      slate: {
        getText: () => string;
        getChildren: () => unknown;
      };
    };
  }
}

// Custom inline atomic Mention node matching YouGile / TipTap mention chips
const MentionNode = TiptapNode.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  selectable: false,
  atom: true,
  addAttributes() {
    return {
      label: {
        default: '@Никита',
        parseHTML: (element: HTMLElement) => element.getAttribute('data-mention') || element.textContent,
        renderHTML: (attributes: Record<string, string>) => ({ 'data-mention': attributes.label }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-mention]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, { class: 'mention', contenteditable: 'false' }),
      String(node.attrs.label ?? '@Никита'),
    ];
  },
});

const SlateHarness: React.FC<{ onReady: (api: { getText: () => string; getChildren: () => unknown }) => void }> = ({
  onReady,
}) => {
  const editor = useMemo(() => withReact(createSlateEditor()), []);
  const [value, setValue] = useState<Descendant[]>([
    {
      // @ts-expect-error standard Slate element shape for test fixture
      type: 'paragraph',
      children: [
        { text: 'Мы проверили ' },
        { text: 'ошыбка', bold: true },
        { text: ' и знаем что всё готово.' },
      ],
    },
  ]);

  React.useEffect(() => {
    onReady({
      getText: () =>
        editor.children
          .map((n: any) => (n.children ?? []).map((c: any) => c.text ?? '').join(''))
          .join('\n'),
      getChildren: () => JSON.parse(JSON.stringify(editor.children)),
    });
  }, [editor, onReady]);

  const renderLeaf = ({ attributes, children, leaf }: RenderLeafProps) => {
    const typed = leaf as { bold?: boolean };
    return <span {...attributes}>{typed.bold ? <strong>{children}</strong> : children}</span>;
  };

  return (
    <Slate editor={editor} initialValue={value} onChange={setValue}>
      <Editable
        id="editor-slate"
        className="editor-box"
        renderLeaf={renderLeaf}
        spellCheck={false}
      />
    </Slate>
  );
};

async function mountAllEditors() {
  try {
    // 1. TipTap / ProseMirror (core + bold + batch comma insertion)
    const tiptapHost = document.getElementById('host-tiptap')!;
    const tiptap = new Editor({
      element: tiptapHost,
      extensions: [StarterKit],
      content: '<p>Мы проверили <strong>ошыбка</strong> и знаем что всё готово.</p>',
      editorProps: {
        attributes: { id: 'editor-tiptap', class: 'editor-box' },
      },
    });

    // 2. TipTap / ProseMirror with YouGile-style atomic @-mention node
    const tiptapYougileHost = document.getElementById('host-tiptap-yougile')!;
    const tiptapYougile = new Editor({
      element: tiptapYougileHost,
      extensions: [StarterKit, MentionNode],
      content: '<p><span data-mention="@Никита">@Никита</span>, мы проверили <strong>ошыбка</strong> в заказе.</p>',
      editorProps: {
        attributes: { id: 'editor-tiptap-yougile', class: 'editor-box' },
      },
    });

    // 3. Meta Lexical (RichText + History)
    const lexicalEl = document.getElementById('editor-lexical')!;
    const lexical = createLexicalEditor({
      namespace: 'msc-e2e-lexical',
      onError(error) {
        throw error;
      },
    });
    lexical.setRootElement(lexicalEl);
    registerRichText(lexical);
    registerHistory(lexical, createEmptyHistoryState(), 300);
    lexical.update(
      () => {
        const root = $getRoot();
        root.clear();
        const p = $createParagraphNode();
        const t1 = $createTextNode('Мы проверили ');
        const t2 = $createTextNode('ошыбка');
        t2.toggleFormat('bold');
        const t3 = $createTextNode(' и знаем что всё готово.');
        p.append(t1, t2, t3);
        root.append(p);
      },
      { discrete: true }
    );

    // 4. Quill 2 (Delta / Parchment with bold + italic multi-tag phrase)
    const quillHost = document.getElementById('host-quill')!;
    const quill = new Quill(quillHost, {});
    quill.setContents([
      { insert: 'Мы проверили ' },
      { insert: 'ошыбка', attributes: { bold: true } },
      { insert: ' ' },
      { insert: 'согласно', attributes: { bold: true } },
      { insert: ' ' },
      { insert: 'приказа', attributes: { italic: true } },
      { insert: '.\n' },
    ] as any);
    quill.root.id = 'editor-quill';
    quill.root.classList.add('editor-box');

    // 5. CKEditor 5 (ClassicEditor GPL with Essentials, Paragraph, Bold, Italic)
    const ckHost = document.getElementById('host-ckeditor5')!;
    const ckEditor = await ClassicEditor.create(ckHost, {
      licenseKey: 'GPL',
      plugins: [Essentials, Paragraph, Bold, Italic],
      toolbar: ['bold', 'italic'],
      initialData: '<p>Мы проверили <strong>ошыбка</strong> и знаем что всё готово.</p>',
    });

    // 6. Slate (React-controlled Editable)
    const slateHost = document.getElementById('host-slate')!;
    const slateApi = await new Promise<{ getText: () => string; getChildren: () => unknown }>((resolve) => {
      createRoot(slateHost).render(<SlateHarness onReady={resolve} />);
    });

    window.__REAL_EDITORS__ = {
      tiptap: {
        getText: () => tiptap.getText(),
        getHTML: () => tiptap.getHTML(),
        getJSON: () => tiptap.getJSON(),
      },
      tiptapYougile: {
        getText: () => tiptapYougile.getText(),
        getHTML: () => tiptapYougile.getHTML(),
        getJSON: () => tiptapYougile.getJSON(),
      },
      lexical: {
        getText: () => lexical.getEditorState().read(() => $getRoot().getTextContent()),
        getLeaves: () =>
          lexical.getEditorState().read(() => {
            const leaves: Array<{ text: string; format: number }> = [];
            const root = $getRoot();
            for (const block of root.getChildren() as any[]) {
              for (const child of (block.getChildren?.() ?? []) as any[]) {
                leaves.push({
                  text: child.getTextContent?.() ?? '',
                  format: child.getFormat?.() ?? 0,
                });
              }
            }
            return leaves;
          }),
      },
      quill: {
        getText: () => quill.getText(),
        getOps: () => (quill.getContents() as { ops?: unknown[] }).ops ?? [],
      },
      ckeditor5: {
        getData: () => ckEditor.getData(),
      },
      slate: slateApi,
    };

    window.__REAL_EDITORS_READY__ = true;
  } catch (err) {
    window.__REAL_EDITORS_ERROR__ = err instanceof Error ? err.stack || err.message : String(err);
    throw err;
  }
}

void mountAllEditors();
