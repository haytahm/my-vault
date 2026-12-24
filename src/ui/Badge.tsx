import { CreditCard, Globe, StickyNote } from 'lucide-react';
import type { Item, ItemType } from '../core/model';

const TypeIcon = ({ type }: { type: ItemType }) => (type === 'login' ? <Globe /> : type === 'card' ? <CreditCard /> : <StickyNote />);

export function Badge({ item }: { item: Item }) {
  const hue = [...item.title].reduce((h, c) => (h * 31 + c.codePointAt(0)!) % 130, 7) + 180; // cyan to violet, one family
  const letter = [...item.title.trim()][0]?.toLocaleUpperCase();
  return <span className="badge" style={{ '--hue': hue } as React.CSSProperties} aria-hidden="true">{item.type === 'login' && letter ? letter : <TypeIcon type={item.type} />}</span>;
}
