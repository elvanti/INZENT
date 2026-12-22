import { ChevronRightIcon } from '../ui/icons';
import { Mark } from '../ui/Mark';
import s from './Placeholder.module.css';

/** v2 로 아직 옮기지 않은 화면: 같은 기능을 v1 화면에서 연다 */
export function LaterPage({ title, v1Path }: { title: string; v1Path: string }) {
  return (
    <section className={s.card} aria-labelledby="later-h">
      <Mark size={220} />
      <h1 id="later-h">{title}</h1>
      <p>v2 화면을 만드는 중이에요. 지금은 v1 화면에서 같은 일을 할 수 있어요.</p>
      <a className={s.btn} href={v1Path}>
        v1 {title} 화면 열기 <ChevronRightIcon size={18} />
      </a>
    </section>
  );
}
