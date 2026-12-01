// The Size control of the family page (E60.4).
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { HERO_SIZE } from '../preview/sizeControl';
import SizeControl from './SizeControl.vue';

function mountWith(modelValue: number, resettable = true) {
  return mount(SizeControl, {
    props: { modelValue, bounds: HERO_SIZE, target: 'Specimen', resettable },
  });
}

describe('SizeControl', () => {
  it('shows the same value in the slider and the field', () => {
    const w = mountWith(160);
    const slider = w.get('[data-testid="size-slider"]').element as HTMLInputElement;
    expect(slider.value).toBe('160');
    expect(slider.min).toBe('48');
    expect(slider.max).toBe('240');
    expect((w.get('[data-testid="size-field"] input').element as HTMLInputElement).value).toBe(
      '160',
    );
  });

  it('sets the size as the slider moves', async () => {
    const w = mountWith(132);
    await w.get('[data-testid="size-slider"]').setValue('200');
    expect(w.emitted('update:modelValue')).toEqual([[200]]);
  });

  it('saves the field on commit, not while typing, inside the range', async () => {
    const w = mountWith(132);
    const field = w.get('[data-testid="size-field"] input');
    (field.element as HTMLInputElement).value = '500';
    await field.trigger('input');
    expect(w.emitted('update:modelValue')).toBeUndefined();
    await field.trigger('change');
    expect(w.emitted('update:modelValue')).toEqual([[240]]);
  });

  it('shows the reset button only off the default, and it puts 132 back', async () => {
    expect(mountWith(132).find('[data-testid="size-reset"]').exists()).toBe(false);
    const w = mountWith(180);
    await w.get('[data-testid="size-reset"]').trigger('click');
    expect(w.emitted('update:modelValue')).toEqual([[132]]);
    expect(mountWith(180, false).find('[data-testid="size-reset"]').exists()).toBe(false);
  });
});
