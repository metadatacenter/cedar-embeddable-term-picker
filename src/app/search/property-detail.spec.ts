import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { PropertyDetailComponent } from './property-detail';
import type { PropertyHierarchy, PropertyHit } from './search-types';
import { TerminologyClient } from './terminology-client';
import { provideLocalization } from '../i18n/localization';

const part: PropertyHit = {
  type: 'property',
  sourceSystem: 'bioportal',
  sourceAcronym: 'RO',
  versionId: 'current',
  termIri: 'urn:part',
  termLabel: 'part of',
  propertyKind: 'object',
  obsolete: false,
  hasChildren: false,
};

const hierarchy: PropertyHierarchy = {
  selected: {
    sourceAcronym: 'RO',
    versionId: 'current',
    property: { iri: 'urn:part', kind: 'object', label: 'part of', obsolete: false, parents: [], literals: [] },
  },
  ancestors: [],
  children: [],
  offset: 0,
};

describe('the property panel', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('reports the releases it read, with their labels, and only those that hold properties', async () => {
    const client = {
      propertyHierarchy: vi.fn().mockResolvedValue(hierarchy),
      propertyVersions: vi.fn().mockResolvedValue([
        { id: 'current', effectiveDate: '2026-11-01', declaredVersion: '2026-11', propertiesAvailable: true },
        { id: 'older', effectiveDate: '2025-01-01', propertiesAvailable: false },
      ]),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: TerminologyClient, useValue: client }, ...provideLocalization()],
    });
    const fixture = TestBed.createComponent(PropertyDetailComponent);
    const releases = vi.fn();
    fixture.componentInstance.releases.subscribe(releases);
    fixture.componentRef.setInput('hit', part);
    await fixture.whenStable();
    expect(releases).toHaveBeenCalledOnce();
    expect(releases).toHaveBeenCalledWith([
      { id: 'current', effectiveDate: '2026-11-01', declaredVersion: '2026-11', propertiesAvailable: true },
    ]);
  });

  it('reads no releases where the host pins them, and reports none', async () => {
    const client = {
      propertyHierarchy: vi.fn().mockResolvedValue(hierarchy),
      propertyVersions: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: TerminologyClient, useValue: client }, ...provideLocalization()],
    });
    const fixture = TestBed.createComponent(PropertyDetailComponent);
    const releases = vi.fn();
    fixture.componentInstance.releases.subscribe(releases);
    fixture.componentRef.setInput('hit', part);
    fixture.componentRef.setInput('allowVersions', false);
    await fixture.whenStable();
    expect(client.propertyVersions).not.toHaveBeenCalled();
    expect(releases).not.toHaveBeenCalled();
  });
});
