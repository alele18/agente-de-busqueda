/**
 * Converts a browser File object into a base64 string without corrupting binary documents
 * (.doc, .docx, .pdf, .xls, .xlsx, .ppt, .pptx, .odt, .rtf, images, etc.).
 */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Error leyendo archivo'));
    reader.readAsDataURL(file);
  });
}

/**
 * Formats a file extension badge label (e.g. ".doc" -> "DOC").
 */
export function getFormatLabel(fileName = '', extension = '') {
  const ext = (extension || (fileName.includes('.') ? '.' + fileName.split('.').pop() : '')).toLowerCase();
  return ext ? ext.replace(/^\./, '').toUpperCase() : 'ARCHIVO';
}
