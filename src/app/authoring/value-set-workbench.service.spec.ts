import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Localizer } from '../i18n/localization';
import type { CetpFieldResult, CetpFieldSource, CetpFieldCodec } from '../cetp-public-api';
import type { Field } from './field';
import { ValueSetWorkbenchService } from './value-set-workbench.service';

const source: Field = { id: 0, type: 'controlledTerms', name: 'First', defaultValue: { kind: 'none' } };
const next: Field = { ...source, name: 'Next' };
const item: CetpFieldResult = { type: 'field', id: 'urn:field', name: 'Imported' };
const codec: CetpFieldCodec = {
  read: () => ({ type: 'controlledTerms', name: item.name, atId: item.id }),
  write: () => ({}),
};
function workbench() {
  TestBed.configureTestingModule({
    providers: [ValueSetWorkbenchService, { provide: Localizer, useValue: { t: (key: string) => key } }],
  });
  return TestBed.inject(ValueSetWorkbenchService);
}

describe('workbench draft lifetime', () => {
  it('aborts repository reads and ignores late results after the host replaces a field', async () => {
    const wb = workbench();
    let complete!: (result: Record<string, unknown>) => void;
    const pending = new Promise<Record<string, unknown>>((resolve) => (complete = resolve));
    const load = vi.fn<CetpFieldSource['load']>(() => pending);
    const repo: CetpFieldSource = { search: async () => ({ results: [item] }), load };
    wb.open(source, repo, codec);
    await wb.searchRepository('term');
    expect(wb.repoResults()).toEqual([item]);
    const result = wb.importRepositoryField(item);
    await Promise.resolve();
    wb.open(next);
    expect(load.mock.calls[0]?.[1].signal.aborted).toBe(true);
    complete({ '@type': 'https://schema.metadatacenter.org/core/TemplateField' });
    expect(await result).toBe(false);
    expect(wb.workingCopy()?.name).toBe('Next');
    expect(wb.repoResults()).toEqual([]);
    expect(wb.repoBusy()).toBe(false);
  });
  it('drops a pending file when the input panel closes', async () => {
    const wb = workbench();
    wb.open(source, undefined, codec);
    const pending = wb.importFile({
      size: 80,
      text: async () => '{"@type":"https://schema.metadatacenter.org/core/TemplateField"}',
    });
    wb.discardPendingInput();
    expect(await pending).toBe(false);
    expect(wb.workingCopy()?.name).toBe('First');
  });
  it('keeps the input untouched during paste, diff selection, and undo', () => {
    const wb = workbench();
    wb.open(source);
    wb.reviewCodedPaste('Melanoma\thttp://example.org/Melanoma\tDOID');
    expect(wb.addReviewedPasteToWorkingCopy()).toBe(1);
    expect(wb.selectedSet()?.constraints).toHaveLength(1);
    wb.selectAllDiffItems(false);
    expect(wb.selectedSet()).toBeNull();
    expect(wb.undoDraft()).toBe(true);
    expect(wb.workingCopy()?.constraints).toEqual([]);
    expect(source.controlledTermConstraints).toBeUndefined();
  });
});
