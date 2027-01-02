import { rankOf, rename, VETERANCY } from '../sim/veterancy';
import type { Squad } from '../sim/world';

/** The small form for naming a veteran squad: pick from the list or type one. */
export class Namer {
  private squad: Squad | null = null;

  constructor(private el: HTMLFormElement) {
    const field = el.querySelector('input')!;
    el.querySelector('#namer-list')!.replaceChildren(
      ...VETERANCY.names.map((name) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = name;
        button.addEventListener('click', () => this.save(name));
        return button;
      }),
    );
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      this.save(field.value);
    });
    el.querySelector('#namer-close')!.addEventListener('click', () => this.close());
    // Typing a name must not give orders.
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.close();
    });
  }

  open(squad: Squad): void {
    this.squad = squad;
    this.el.querySelector('input')!.value = '';
    this.el.querySelector('#namer-title')!.textContent = `Name this ${VETERANCY.ranks[rankOf(squad) - 1].name.toLowerCase()} ${squad.def.name}`;
    this.el.hidden = false;
  }

  close(): void {
    this.squad = null;
    this.el.hidden = true;
  }

  private save(name: string): void {
    if (this.squad && rename(this.squad, name)) this.close();
  }
}
