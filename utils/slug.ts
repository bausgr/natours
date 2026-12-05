// slugify is a CommonJS module; its types describe an ES default export,
// which at runtime is also available as `.default`.
import slugifyModule from 'slugify';

const slugify = slugifyModule.default;

// "The Forest Hiker" → "the-forest-hiker"
export const toSlug = (name: string) => slugify(name, { lower: true });
