/**
 * @module web/MadeFiles
 * @description Il file chiesto, sotto la risposta: un tocco e si scarica, composto in quel momento.
 */
import { useState } from 'react';
import { Icon } from './Icon';
import { parseBlocks } from './Markdown';

const KIND: Record<string, string> = { xlsx: 'Excel', docx: 'Word', csv: 'CSV' };

export default function MadeFiles({ names, text, notify }: { names: string[]; text: string; notify: (text: string) => void }) {
  const [done, setDone] = useState('');
  const save = async (name: string) => {
    try {
      const file = await (await import('./made-files')).makeFile(name, parseBlocks(text));
      if (!file) { notify('Nella risposta non c’è una tabella da mettere nel file.'); return; }
      const url = URL.createObjectURL(file), link = document.createElement('a');
      link.href = url; link.download = name; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
      setDone(name); window.setTimeout(() => setDone(''), 1_600);
    } catch { notify('Non sono riuscito a creare il file.'); }
  };
  return (
    <ul className="made-files" aria-label="File pronti">
      {names.map((name) => (
        <li key={name}><button type="button" onClick={() => void save(name)}>
          <span className="made-kind" data-kind={name.split('.').at(-1)!.toLowerCase()}><Icon name="file" size={18} /></span>
          <span><b>{name}</b><small>{KIND[name.split('.').at(-1)!.toLowerCase()]}</small></span>
          <Icon name={done === name ? 'check' : 'download'} size={17} />
        </button></li>
      ))}
    </ul>
  );
}