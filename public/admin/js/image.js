// Shrinks a chosen photo in the browser before it is uploaded. Vercel accepts
// at most 4.5 MB per request and the tour form sends four images at once. The
// server resizes to 2000 px wide again and checks the real format, so this is
// only about size: a file that is already small, or one the browser cannot
// decode, is sent unchanged.
const MAX_WIDTH = 2000;
const SMALL_ENOUGH = 800 * 1024; // bytes

export const downscale = async (file) => {
  if (file.size <= SMALL_ENOUGH) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_WIDTH / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    );
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg' });
  } catch {
    return file; // the server decides whether it is a valid image
  }
};
