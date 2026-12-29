/** Orders that only some squads have, shown above the squad cards when they apply. */
export interface Action {
  id: string;
  label: string;
  /** KeyboardEvent.code */
  key: string;
  /** Whether the selection has anything that could ever do this. */
  show: (selected: number[]) => boolean;
  enabled: (selected: number[]) => boolean;
  pressed?: () => boolean;
  run: (selected: number[]) => void;
}

export class ActionBar {
  private buttons: { action: Action; el: HTMLButtonElement }[];

  constructor(
    private el: HTMLElement,
    actions: Action[],
    private selected: () => number[],
  ) {
    this.buttons = actions.map((action) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = `a-${action.id}`;
      button.textContent = action.label;
      button.addEventListener('click', () => action.run(this.selected()));
      el.append(button);
      return { action, el: button };
    });
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const ids = this.selected();
      const hit = this.buttons.find(({ action }) => action.key === e.code);
      if (hit && hit.action.show(ids) && hit.action.enabled(ids)) hit.action.run(ids);
    });
  }

  update(): void {
    const ids = this.selected();
    let any = false;
    for (const { action, el } of this.buttons) {
      const show = action.show(ids);
      any ||= show;
      el.hidden = !show;
      if (!show) continue;
      el.disabled = !action.enabled(ids);
      if (action.pressed) el.setAttribute('aria-pressed', String(action.pressed()));
    }
    this.el.hidden = !any;
  }
}
