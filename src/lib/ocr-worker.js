// Appended to the verified Tesseract.js Core build to run in a classic worker.
let tess;
let api;

self.onmessage = async ({ data }) => {
  try {
    if (data.model) {
      tess = await TesseractCore();
      const file = `/${data.language}.traineddata`;
      tess.FS.writeFile(file, new Uint8Array(data.model));
      api = new tess.TessBaseAPI();
      if (api.Init('/', data.language, 1) !== 0) throw new Error('Could not load the OCR language.');
      tess.FS.unlink(file);
      self.postMessage({});
      return;
    }

    const { width, height, image, tables } = data;
    const header = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`);
    const pgm = new Uint8Array(header.length + image.byteLength);
    pgm.set(header);
    pgm.set(new Uint8Array(image), header.length);
    // Tesseract.js Core's SetImageFile reads from this fixed virtual path.
    tess.FS.writeFile('/input', pgm);
    try {
      if (api.SetImageFile(1, 0) === 1) throw new Error('Could not read the rendered page.');
      api.SetPageSegMode(tables ? 11 : 3); // Sparse cell text or automatic page layout.
      api.Recognize(null);
      const text = api.GetUTF8Text();
      if (text.length > 512 * 1024) throw new Error('OCR returned too much text for one page.');
      const positions = tables ? api.GetTSVText() : '';
      self.postMessage({ text, tsv: positions.length < 4_000_000 ? positions : '' });
    } finally {
      tess.FS.unlink('/input');
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'The OCR worker failed.' });
  }
};
