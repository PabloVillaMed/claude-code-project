// Marcas de comida y bebida de la publicidad de la calle (vallas, paraderos,
// afiches en los postes, avisos de tienda y sombrillas de los venteros).
//
// Son parodias: el nombre está cambiado (una letra, un diminutivo o la
// palabra en español) para que se reconozca el tipo de producto colombiano
// sin usar la marca real, y los colores van en la misma familia. No hay
// logotipos copiados: todo se dibuja con letras y formas simples
// (render/publicidad.js). Los precios son de barrio, en pesos de 2026.
//
// Cada marca: id, nombre (el letrero grande), rubro, producto (la silueta
// que se dibuja), colores [fondo, letra, acento], lema y precio del afiche.

export const MARCAS = [
  { id: 'postovon', nombre: 'Postovón', rubro: 'gaseosa', producto: 'botella', colores: ['#f4f4f0', '#d8202a', '#1d4e9e'], letra: 'italica', lema: 'Destapa lo nuestro', precio: 'Personal $2.500' },
  { id: 'colombianita', nombre: 'La Colombianita', rubro: 'gaseosa', producto: 'botella', colores: ['#f28a12', '#4a2209', '#ffd84a'], letra: 'redonda', lema: '¡La nuestra, bien fría!', precio: '400 ml $2.800' },
  { id: 'ponimalta', nombre: 'Poni Malta', rubro: 'malta', producto: 'botella', colores: ['#3b1d10', '#f6c343', '#c8102e'], letra: 'gruesa', lema: 'Energía pa’ rato', precio: '$2.800' },
  { id: 'aquila', nombre: 'Áquila', rubro: 'cerveza', producto: 'lata', colores: ['#ffd100', '#c8102e', '#0b3a8f'], letra: 'gruesa', lema: 'Bien fría pa’l parche', precio: '2 x $6.500' },
  { id: 'pilsena', nombre: 'Pilsena', rubro: 'cerveza', producto: 'botella', colores: ['#0a3d91', '#ffffff', '#e8b21a'], letra: 'serifa', lema: 'Cerveza paisa de pura cepa', precio: '$3.500' },
  { id: 'clubcolombiano', nombre: 'Club Colombiano', rubro: 'cerveza', producto: 'botella', colores: ['#141414', '#d4af37', '#b3121a'], letra: 'serifa', lema: 'Dorada, como el país', precio: '$4.200' },
  { id: 'poquer', nombre: 'Póquer', rubro: 'cerveza', producto: 'lata', colores: ['#d52b1e', '#ffffff', '#111111'], letra: 'gruesa', lema: 'Pa’ compartir con los amigos', precio: 'Six pack $19.900' },
  { id: 'antioquenito', nombre: 'Antioqueñito', rubro: 'aguardiente', producto: 'garrafa', colores: ['#f3efe3', '#c8102e', '#0b3b8c'], letra: 'serifa', lema: 'Tapa azul · Sin azúcar', precio: 'Media $38.000' },
  { id: 'sellorubi', nombre: 'Café Sello Rubí', rubro: 'café', producto: 'taza', colores: ['#a8121b', '#ffffff', '#f2c14e'], letra: 'serifa', lema: 'El tinto de la casa', precio: 'Libra $16.500' },
  { id: 'colanda', nombre: 'Colanda', rubro: 'leche', producto: 'leche', colores: ['#ffffff', '#00843d', '#f2c500'], letra: 'redonda', lema: 'Sabe más a campo', precio: 'Bolsa $4.900' },
  { id: 'alpena', nombre: 'Alpena', rubro: 'yogur', producto: 'vaso', colores: ['#0055a5', '#ffffff', '#7fc8f8'], letra: 'redonda', lema: 'Yogur con cereal', precio: '$3.200' },
  { id: 'rama', nombre: 'Ponqué Rama', rubro: 'ponqué', producto: 'ponque', colores: ['#ffd200', '#d71920', '#7a3e1d'], letra: 'gruesa', lema: 'El ponquecito de siempre', precio: '$2.200' },
  { id: 'yet', nombre: 'Chocolatina Yet', rubro: 'chocolatina', producto: 'chocolatina', colores: ['#1c3f94', '#ffffff', '#e21f26'], letra: 'italica', lema: '¡Con laminitas pa’ coleccionar!', precio: '$1.500' },
  { id: 'zeno', nombre: 'Salchichas Zenó', rubro: 'carnes frías', producto: 'salchicha', colores: ['#e30613', '#ffe600', '#ffffff'], letra: 'gruesa', lema: 'Pa’ la lonchera', precio: 'Paquete $8.900' },
  { id: 'marguerita', nombre: 'Papas Marguerita', rubro: 'paquetes', producto: 'paquete', colores: ['#ffc72c', '#e4002b', '#0047bb'], letra: 'italica', lema: 'Crocantes de verdad', precio: '$2.500' },
  { id: 'kremhelado', nombre: 'Krem Helado', rubro: 'helados', producto: 'paleta', colores: ['#e4002b', '#ffffff', '#7ac4e8'], letra: 'redonda', lema: 'Paletas · Conos · Vasitos', precio: 'Paleta $2.000' },
];

export const MARCA = Object.fromEntries(MARCAS.map((m) => [m.id, m]));

/** Marcas de las vallas de azotea (8 casillas del atlas, en este orden). */
export const VALLAS = ['aquila', 'postovon', 'colombianita', 'antioquenito', 'pilsena', 'ponimalta', 'sellorubi', 'clubcolombiano'];
/** Marcas de los paneles de los paraderos (8 casillas). */
export const MUPIS = ['colanda', 'rama', 'yet', 'kremhelado', 'poquer', 'alpena', 'marguerita', 'zeno'];
/** Afiches pegados en los postes: todas (16 casillas). */
export const AFICHES = MARCAS.map((m) => m.id);
/** Marcas que patrocinan el aviso de las tiendas de barrio (el letrero con la marca al lado). */
export const PATROCINIO_TIENDA = ['postovon', 'aquila', 'colombianita', 'pilsena', 'poquer', 'ponimalta'];
/** Sombrillas de los venteros ambulantes (franjas con el nombre). */
export const SOMBRILLAS = ['postovon', 'colombianita', 'kremhelado', 'aquila', 'ponimalta', 'colanda'];

/** Marca que le toca a algo según su posición (estable, sin gastar el azar de la ciudad). */
export function marcaPorPosicion(lista, x, z) {
  const h = Math.abs(Math.floor(x * 7.31 + z * 3.17) ^ Math.floor(z * 5.03 - x * 1.91));
  return lista[h % lista.length];
}
