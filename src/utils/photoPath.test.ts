import { describe, expect, it } from 'vitest';
import { isValidPhotoPath } from './photoPath';

const CLINIC = '11111111-1111-4111-8111-111111111111';
const PHOTO = '22222222-2222-4222-8222-222222222222';

describe('patient photo paths', () => {
  it('accepts the only shape the app creates', () => {
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.jpg`)).toBe(true);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.jpeg`)).toBe(true);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.png`)).toBe(true);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.webp`)).toBe(true);
  });

  it('refuses traversal, foreign folders and non-image names', () => {
    expect(isValidPhotoPath(`../${PHOTO}.jpg`)).toBe(false);
    expect(isValidPhotoPath(`${CLINIC}/../${PHOTO}.jpg`)).toBe(false);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.svg`)).toBe(false);
    expect(isValidPhotoPath(`${CLINIC}/${PHOTO}.jpg.exe`)).toBe(false);
    expect(isValidPhotoPath(`photo:${CLINIC}/${PHOTO}.jpg`)).toBe(false);
    expect(isValidPhotoPath('')).toBe(false);
    expect(isValidPhotoPath(null)).toBe(false);
  });
});
