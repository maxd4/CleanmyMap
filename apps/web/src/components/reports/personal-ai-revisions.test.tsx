/** @vitest-environment jsdom */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PersonalAiRevisions } from './personal-ai-revisions';
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | undefined; let container: HTMLDivElement | undefined;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); vi.unstubAllGlobals(); });
describe('PersonalAiRevisions', () => {
  it('renders an idempotent revision returned twice only once by stable id', async () => {
    let key = 0;
    vi.stubGlobal('crypto', { randomUUID: () => `request-${++key}` });
    const revision = { id: 'revision-stable', created_at: '2026-12-11T00:00:00.000Z', previous_methodology_version: 'm1', previous_factor_version: 'f1', methodology_version: 'm2', factor_version: 'f2', previous_snapshot: { physicalTotals: { operationalKgCo2e: 2 } }, revised_snapshot: { physicalTotals: { operationalKgCo2e: 2 } } };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ item: revision }), { status: 201 })));
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    await act(async () => { root!.render(<PersonalAiRevisions declarationId="declaration-1" imported={false} />); });
    await act(async () => { const details = container!.querySelector('details')!; details.open = true; details.dispatchEvent(new Event('toggle', { bubbles: true })); });
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent?.includes('Recalculer selon la méthode actuelle'))!;
    await act(async () => { button.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await act(async () => { button.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(container!.textContent).toContain("Nouvelle révision scientifique ajoutée. La version d’origine est conservée.");
    expect(container!.querySelector('summary')?.textContent).toBe("Historique des révisions scientifiques");
    expect(container.querySelectorAll('li')).toHaveLength(1);
  });
});
