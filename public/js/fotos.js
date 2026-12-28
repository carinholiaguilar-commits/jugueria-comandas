// Foto del producto tomada con el celular o elegida de la galería: se recorta cuadrada, se achica y se guarda en Supabase Storage.
import { sb, errorDeCampo } from './base.js';

const LADO = 640;

/** Archivo del celular -> lienzo cuadrado con el centro de la foto. */
export async function prepararFoto(archivo) {
  const img = await createImageBitmap(archivo).catch(() => { throw errorDeCampo('No pudimos abrir esa foto. Prueba con otra o tómala con la cámara.'); });
  const lado = Math.min(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = c.height = LADO;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, LADO, LADO);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, LADO, LADO);
  img.close();
  return c;
}

/** Devuelve el nombre que se guarda en el producto. Empieza con "f-" para distinguirla de las que vienen con la web. */
export async function subirFoto(lienzo) {
  const nombre = `f-${crypto.randomUUID()}`;
  const datos = await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.85));
  const { error } = await sb.storage.from('fotos').upload(`${nombre}.jpg`, datos, { contentType: 'image/jpeg', cacheControl: '31536000' });
  if (error) { console.error(error); throw errorDeCampo('No se pudo subir la foto. Revisa el internet e intenta otra vez.'); }
  return nombre;
}
