import type { CetpConstraintContext } from '../cetp-public-api';
import type { ControlledTermSet } from '../search/constraint-set';
export type * from '../search/constraint-set';
export { JsonSourcePolicy } from 'cedar-model-typescript-library/policy';
export interface Field {
  id: number;
  type: string;
  name: string;
  helpText?: string | undefined;
  atId?: string | undefined;
  artifact?: CetpConstraintContext['artifact'];
  controlledTermConstraints?: ControlledTermSet | undefined;
  defaultValue: NonNullable<CetpConstraintContext['defaultValue']> | { kind: 'none' };
}
export const allowsOptions = (type: string) =>
  ['multipleChoice', 'checkboxes', 'singleChoiceList', 'multipleChoiceList'].includes(type);
