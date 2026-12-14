import { Pipe, PipeTransform } from '@angular/core';
import { countKey } from '../i18n/localization';

@Pipe({ name: 'countKey' })
export class CountKeyPipe implements PipeTransform {
  transform(key: string, count: number): string {
    return countKey(key, count);
  }
}
