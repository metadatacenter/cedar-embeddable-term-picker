import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { CedarEmbeddableTermPicker } from './cedar-embeddable-term-picker';
import { TerminologyClient } from './search/terminology-client';
import type { BranchConstraint, ControlledTermSet } from './search/constraint-set';
import type { ClassHit, SearchResponse } from './search/search-types';
import { at } from '../testing/at';

const DOID = 'http://purl.obolibrary.org/obo/';

const branch: BranchConstraint = {
  sourceType: 'ontology-branch',
  branchRootId: `${DOID}DOID_4`,
  branchRootName: 'disease',
  sourceId: 'DOID',
};

const retired: ClassHit = {
  type: 'class',
  sourceSystem: 'bioportal',
  sourceAcronym: 'DOID',
  termIri: `${DOID}DOID_old`,
  termType: 'class',
  termLabel: 'old disease',
  obsolete: true,
  hasChildren: false,
  descendantCount: 0,
};

const checkbox = (root: ShadowRoot) => root.querySelector<HTMLInputElement>('.include-inactive input');

function answerWith(hit: ClassHit): SearchResponse {
  return {
    query: hit.termIri,
    sources: [{ sourceSystem: 'bioportal', sourceAcronym: hit.sourceAcronym, served: 'local', pinnable: true }],
    results: { class: { totalCount: 1, countCapped: false, page: 1, pageSize: 1, collection: [hit] } },
  };
}

describe('how a branch is read, and whether retired terms are included', () => {
  const client = { setBaseUrl: vi.fn(), search: vi.fn(), searchWithin: vi.fn(), hierarchy: vi.fn() };

  beforeEach(() => {
    client.search.mockReset().mockResolvedValue(answerWith({ ...retired, obsolete: false }));
    client.searchWithin.mockReset().mockResolvedValue(answerWith(retired));
    TestBed.configureTestingModule({}).overrideComponent(CedarEmbeddableTermPicker, {
      set: { providers: [{ provide: TerminologyClient, useValue: client }] },
    });
  });
  afterEach(() => TestBed.resetTestingModule());

  async function setup(set: ControlledTermSet, options: { readOnly?: boolean } = {}) {
    const fixture = TestBed.createComponent(CedarEmbeddableTermPicker);
    fixture.componentRef.setInput('terminologyBaseUrl', 'https://terms.example/');
    fixture.componentRef.setInput('selectionMode', 'constraints');
    fixture.componentRef.setInput('constraintSet', set);
    if (options.readOnly) fixture.componentRef.setInput('readOnly', true);
    await fixture.whenStable();
    const root = (fixture.nativeElement as HTMLElement).shadowRoot!;
    const picker = fixture.componentInstance;
    const applied: ControlledTermSet[] = [];
    picker.constraintsSelected.subscribe((emitted) => applied.push(emitted));
    const apply = () => {
      picker['applyConstraints']();
      return at(applied, -1);
    };
    const expand = async (index = 0) => {
      at(root.querySelectorAll<HTMLButtonElement>('.constraint-toggle'), index).click();
      await fixture.whenStable();
    };
    return { fixture, root, picker, apply, expand };
  }

  describe('a branch operator', () => {
    it('offers the three operators beside the depth, and reads an absent one as is-a', async () => {
      const { root, expand } = await setup({ constraints: [branch], actions: [] });
      await expand();
      const select = root.querySelector<HTMLSelectElement>('.operator-editor select')!;
      expect(root.querySelector('.operator-caption label')?.getAttribute('for')).toBe(select.id);
      expect([...select.options].map((option) => [option.value, option.textContent?.trim()])).toEqual([
        ['is-a', 'Include root and descendants'],
        ['descendant-of', 'Descendants only (exclude root)'],
        ['descendant-leaf', 'Leaf terms only'],
      ]);
      expect(select.value).toBe('is-a');
      // Beside the depth: the operator's term follows the depth's description in the same list.
      const terms = [...root.querySelectorAll('.constraint-details dt')].map((dt) => dt.textContent?.trim());
      expect(terms.indexOf('Branch scope')).toBe(terms.indexOf('Branch depth') + 1);
    });

    it('selects the operator a branch states', async () => {
      const { root, expand } = await setup({ constraints: [{ ...branch, operator: 'descendant-leaf' }], actions: [] });
      await expand();
      expect(root.querySelector<HTMLSelectElement>('.operator-editor select')?.value).toBe('descendant-leaf');
    });

    it.each(['descendant-of', 'descendant-leaf'] as const)(
      'writes %s into the applied set when chosen',
      async (operator) => {
        const { fixture, root, apply, expand } = await setup({ constraints: [branch], actions: [] });
        await expand();
        const select = root.querySelector<HTMLSelectElement>('.operator-editor select')!;
        select.value = operator;
        select.dispatchEvent(new Event('change'));
        await fixture.whenStable();
        expect(at(apply().constraints, 0)).toEqual({ ...branch, operator });
        // The row stays open through the edit, with the new choice selected.
        expect(root.querySelector<HTMLSelectElement>('.operator-editor select')?.value).toBe(operator);
      },
    );

    it('writes is-a by leaving the operator out', async () => {
      const { fixture, root, apply, expand } = await setup({
        constraints: [{ ...branch, operator: 'descendant-of' }],
        actions: [],
      });
      await expand();
      const select = root.querySelector<HTMLSelectElement>('.operator-editor select')!;
      select.value = 'is-a';
      select.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      expect(at(apply().constraints, 0)).toEqual(branch);
    });

    it('emits the operator with each edit when the picker is inline', async () => {
      const fixture = TestBed.createComponent(CedarEmbeddableTermPicker);
      fixture.componentRef.setInput('selectionMode', 'constraints');
      fixture.componentRef.setInput('inline', true);
      fixture.componentRef.setInput('constraintSet', { constraints: [branch], actions: [] });
      await fixture.whenStable();
      const emitted: ControlledTermSet[] = [];
      fixture.componentInstance.constraintsSelected.subscribe((set) => emitted.push(set));
      fixture.componentInstance['updateBranchOperator'](0, 'descendant-of');
      expect(at(emitted, -1).constraints).toEqual([{ ...branch, operator: 'descendant-of' }]);
    });

    it('shows the operator as words when read-only', async () => {
      const { root, expand } = await setup(
        { constraints: [{ ...branch, operator: 'descendant-of' }, branch], actions: [] },
        { readOnly: true },
      );
      await expand(0);
      await expand(1);
      expect(root.querySelector('.operator-editor select')).toBeNull();
      expect([...root.querySelectorAll('.operator-editor')].map((dd) => dd.textContent?.trim())).toEqual([
        'Descendants only (exclude root)',
        'Include root and descendants',
      ]);
    });

    it('marks a collapsed branch that accepts less than its whole tree, and leaves the default unmarked', async () => {
      const { root } = await setup({
        constraints: [
          branch,
          { ...branch, branchRootId: `${DOID}DOID_a`, operator: 'descendant-of' },
          { ...branch, branchRootId: `${DOID}DOID_b`, operator: 'descendant-leaf', searchDepth: 2 },
          { ...branch, branchRootId: `${DOID}DOID_c`, searchDepth: 3 },
          { ...branch, branchRootId: `${DOID}DOID_d`, operator: 'is-a', searchDepth: 0 },
        ],
        actions: [],
      });
      const badges = [...root.querySelectorAll('.source-release')].map(
        (cell) => cell.querySelector('.branch-scope')?.textContent?.trim() ?? null,
      );
      expect(badges).toEqual([null, 'descendants only', 'leaf terms only · depth 2', 'depth 3', null]);
    });
  });

  describe('including retired terms', () => {
    it('is off by default, and turning it on and off again writes and removes the flag', async () => {
      const { fixture, root, apply } = await setup({ constraints: [branch], actions: [] });
      const box = checkbox(root)!;
      expect(box.type).toBe('checkbox');
      expect(box.checked).toBe(false);
      expect(box.closest('label')?.textContent?.trim()).toBe('Include retired / obsolete terms');
      box.click();
      await fixture.whenStable();
      expect(apply()).toEqual({ constraints: [branch], actions: [], includeInactive: true });
      expect(checkbox(root)?.checked).toBe(true);
      checkbox(root)!.click();
      await fixture.whenStable();
      expect(apply()).toEqual({ constraints: [branch], actions: [] });
    });

    it('shows a set that includes them as checked', async () => {
      const { root } = await setup({ constraints: [], actions: [], includeInactive: true });
      expect(checkbox(root)?.checked).toBe(true);
    });

    it('says so when read-only only where the set includes them', async () => {
      const on = await setup({ constraints: [branch], actions: [], includeInactive: true }, { readOnly: true });
      expect(checkbox(on.root)).toBeNull();
      expect(on.root.querySelector('.include-inactive-status')?.textContent?.trim()).toBe(
        'Includes retired / obsolete terms',
      );
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({}).overrideComponent(CedarEmbeddableTermPicker, {
        set: { providers: [{ provide: TerminologyClient, useValue: client }] },
      });
      const off = await setup({ constraints: [branch], actions: [] }, { readOnly: true });
      expect(checkbox(off.root)).toBeNull();
      expect(off.root.querySelector('.include-inactive-status')).toBeNull();
    });

    it('searches a field within its constraints with retired terms only when the field includes them', async () => {
      const fixture = TestBed.createComponent(CedarEmbeddableTermPicker);
      fixture.componentRef.setInput('terminologyBaseUrl', 'https://terms.example/');
      fixture.componentRef.setInput('selectionMode', 'term');
      fixture.componentRef.setInput('fieldConstraints', {
        constraints: [{ ...branch, operator: 'descendant-leaf' }],
        actions: [],
        includeInactive: true,
      });
      fixture.detectChanges();
      await fixture.componentInstance['run']('disease');
      const [, scope] = at(client.searchWithin.mock.calls, -1) as [unknown, ControlledTermSet];
      expect(scope.includeInactive).toBe(true);
      expect(at(scope.constraints, 0)).toMatchObject({ operator: 'descendant-leaf' });
    });
  });

  describe('a retired term while retired terms are excluded', () => {
    const term = {
      sourceType: 'ontology-term' as const,
      sourceId: retired.termIri,
      label: 'old disease',
      ontologyId: 'DOID',
    };
    const warning = (root: ShadowRoot) => root.querySelector('.obsolete-warning');

    it('warns once a retired term is chosen, and one click includes retired terms', async () => {
      const { fixture, root, picker, apply } = await setup({ constraints: [], actions: [] });
      expect(warning(root)).toBeNull();
      picker['choose'](retired);
      await fixture.whenStable();
      // The warning is not live; the picker's one live region says what it says.
      expect(root.querySelectorAll('[role=status], [role=alert], [aria-live]')).toHaveLength(1);
      expect(picker['announcement']().map((part) => part.text)).toEqual([
        'Added old disease. old disease is retired or obsolete. Retired and obsolete terms are excluded while “Include retired / obsolete terms” is off.',
      ]);
      expect(warning(root)?.textContent).toContain('old disease is retired or obsolete');
      expect(warning(root)?.textContent).toContain('“Include retired / obsolete terms” is off');
      const button = warning(root)!.querySelector<HTMLButtonElement>('button')!;
      expect(button.textContent?.trim()).toBe('Include retired terms');
      button.click();
      await fixture.whenStable();
      expect(apply().includeInactive).toBe(true);
      expect(warning(root)).toBeNull();
      expect(checkbox(root)?.checked).toBe(true);
      expect(root.activeElement).toBe(checkbox(root));
      // Off again, the warning returns.
      checkbox(root)!.click();
      await fixture.whenStable();
      expect(warning(root)).not.toBeNull();
    });

    it('does not warn about a current term, or where the set already includes retired terms', async () => {
      const current = await setup({ constraints: [], actions: [] });
      current.picker['choose']({ ...retired, obsolete: false });
      await current.fixture.whenStable();
      expect(warning(current.root)).toBeNull();
      expect(current.picker['announcement']().map((part) => part.text)).toEqual(['Added old disease.']);
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({}).overrideComponent(CedarEmbeddableTermPicker, {
        set: { providers: [{ provide: TerminologyClient, useValue: client }] },
      });
      const included = await setup({ constraints: [], actions: [], includeInactive: true });
      included.picker['choose'](retired);
      await included.fixture.whenStable();
      expect(warning(included.root)).toBeNull();
    });

    it('warns about a stored term once its read finds it retired', async () => {
      client.search.mockResolvedValue(answerWith(retired));
      const { fixture, root, apply, expand } = await setup({ constraints: [term], actions: [] });
      expect(warning(root)).toBeNull();
      await expand();
      await fixture.whenStable();
      expect(warning(root)?.textContent).toContain('old disease is retired or obsolete');
      // The marker belongs to the picker; the saved constraint carries no trace of it.
      warning(root)!.querySelector('button')!.click();
      await fixture.whenStable();
      expect(apply()).toEqual({ constraints: [term], actions: [], includeInactive: true });
    });

    it('warns without the button when read-only', async () => {
      client.search.mockResolvedValue(answerWith(retired));
      const { fixture, root, expand } = await setup({ constraints: [term], actions: [] }, { readOnly: true });
      await expand();
      await fixture.whenStable();
      expect(warning(root)?.textContent).toContain('old disease is retired or obsolete');
      expect(warning(root)?.querySelector('button')).toBeNull();
    });
  });
});
