/**
 * @module infrastructure/electron/screen-capture
 * @description Una sola immagine dello schermo in memoria, solo dopo un gesto o un consenso esplicito dell'utente.
 */
const { desktopCapturer, screen } = require('electron');

/** Lato lungo e peso massimi della cattura: leggibile dal modello visivo, testo dello schermo ancora nitido. */
const CAPTURE_MAX_SIDE = 1920;
const CAPTURE_MAX_BYTES = 1_450_000;

/**
 * Cattura in memoria lo schermo indicato (quello dove era aperta la barra) come JPEG base64, oppure null.
 * Avviene solo dopo il gesto esplicito «Schermo» dell'utente e non viene mai scritta su disco altrove.
 */
async function captureDisplay(displayId) {
  try {
    const display = screen.getAllDisplays().find((item) => item.id === displayId) || screen.getPrimaryDisplay();
    const scale = display.scaleFactor || 1;
    const native = { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) };
    const fit = Math.min(1, CAPTURE_MAX_SIDE / Math.max(native.width, native.height));
    const thumbnailSize = { width: Math.round(native.width * fit), height: Math.round(native.height * fit) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize, fetchWindowIcons: false });
    const source = sources.find((item) => String(item.display_id) === String(display.id)) || sources[0];
    if (!source || source.thumbnail.isEmpty()) return null;
    let image = source.thumbnail;
    for (const [quality, side] of [[84, CAPTURE_MAX_SIDE], [74, 1600], [66, 1280]]) {
      const size = image.getSize();
      if (Math.max(size.width, size.height) > side) image = image.resize({ width: Math.round(size.width * side / Math.max(size.width, size.height)), quality: 'best' });
      const jpeg = image.toJPEG(quality);
      if (jpeg.length <= CAPTURE_MAX_BYTES) return jpeg.toString('base64');
    }
    return null;
  } catch {
    return null;
  }
}

module.exports = { captureDisplay };
