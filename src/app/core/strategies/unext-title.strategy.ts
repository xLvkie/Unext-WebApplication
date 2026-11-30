import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';

export const UNEXT_DEFAULT_TITLE = 'UNEXT | Talento universitario';

export function formatUnextTitle(section?: string | null): string {
  const clean = (section ?? '').trim();
  return clean ? `${clean} | UNEXT` : UNEXT_DEFAULT_TITLE;
}

@Injectable({
  providedIn: 'root'
})
export class UnextTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(routerState: RouterStateSnapshot): void {
    const sectionTitle = this.buildTitle(routerState);
    this.title.setTitle(formatUnextTitle(sectionTitle));
  }
}
