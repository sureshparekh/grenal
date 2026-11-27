// Approximate coordinates of match venues (Brazil and South America) for the travel-distance feature.
// Names are matched after removing accents/case and anything after a comma; unknown cities return NaN.

const C = {
  'rio de janeiro': [-22.91, -43.17], 'sao paulo': [-23.55, -46.63], 'belo horizonte': [-19.92, -43.94], 'porto alegre': [-30.03, -51.23],
  'fortaleza': [-3.73, -38.52], 'goiania': [-16.68, -49.25], 'salvador': [-12.97, -38.50], 'curitiba': [-25.43, -49.27], 'recife': [-8.05, -34.88],
  'caxias do sul': [-29.17, -51.18], 'braganca paulista': [-22.95, -46.54], 'santos': [-23.96, -46.33], 'maceio': [-9.67, -35.74], 'cuiaba': [-15.60, -56.10],
  'novo horizonte': [-21.47, -49.22], 'chapeco': [-27.10, -52.62], 'mirassol': [-20.82, -49.52], 'ribeirao preto': [-21.18, -47.81], 'florianopolis': [-27.59, -48.55],
  'criciuma': [-28.68, -49.37], 'ponte preta': [-22.91, -47.06], 'campinas': [-22.91, -47.06], 'belem': [-1.46, -48.50], 'volta redonda': [-22.52, -44.10], 'itu': [-23.26, -47.30],
  'ponta grossa': [-25.10, -50.16], 'sao luis': [-2.53, -44.30], 'sao joao del rei': [-21.14, -44.26], 'londrina': [-23.31, -51.16], 'natal': [-5.79, -35.21],
  'sao bernardo do campo': [-23.69, -46.56], 'ilha do governador': [-22.81, -43.20], 'manaus': [-3.12, -60.02], 'saquarema': [-22.92, -42.51], 'pelotas': [-31.77, -52.34],
  'muriae': [-21.13, -42.37], 'brasilia': [-15.79, -47.88], 'distrito federal': [-15.79, -47.88], 'uberlandia': [-18.92, -48.28], 'nova iguacu': [-22.76, -43.45], 'teresina': [-5.09, -42.80],
  'novo hamburgo': [-29.68, -51.13], 'araraquara': [-21.79, -48.18], 'ijui': [-28.39, -53.92], 'ljui': [-28.39, -53.92], 'barueri': [-23.51, -46.88], 'pouso alegre': [-22.23, -45.94],
  'limeira': [-22.56, -47.40], 'nova lima': [-19.98, -43.85], 'governador valadares': [-18.85, -41.95], 'goverbador valadares': [-18.85, -41.95], 'aracaju': [-10.91, -37.07],
  'brusque': [-27.10, -48.92], 'bage': [-31.33, -54.10], 'patrocinio': [-18.94, -46.99], 'pocos de caldas': [-21.79, -46.56], 'campina grande': [-7.23, -35.88],
  'bento goncalves': [-29.17, -51.52], 'joao pessoa': [-7.12, -34.86], 'patos de minas': [-18.58, -46.52], 'diadema': [-23.69, -46.62], 'sao leopoldo': [-29.76, -51.15],
  'sousa': [-6.76, -38.23], 'juazeiro do norte': [-7.21, -39.32], 'sete lagoas': [-19.47, -44.25], 'resende': [-22.47, -44.45], 'sorocaba': [-23.50, -47.46],
  'itajai': [-26.91, -48.66], 'ipatinga': [-19.47, -42.54], 'rio claro': [-22.41, -47.56], 'alagoinhas': [-12.14, -38.42], 'maringa': [-23.42, -51.94], 'edson passos': [-22.79, -43.42],
  'betim': [-19.97, -44.20], 'indaiatuba': [-23.09, -47.22], 'joinville': [-26.30, -48.85], 'varginha': [-21.55, -45.43], 'arapiraca': [-9.75, -36.66], 'nova friburgo': [-22.28, -42.53],
  'santa cruz do sul': [-29.72, -52.43], 'montes claros': [-16.73, -43.86], 'sao caetano do sul': [-23.62, -46.55], 'boa vista': [2.82, -60.67], 'lagarto': [-10.92, -37.65],
  'cabo frio': [-22.88, -42.02], 'gama': [-16.02, -48.06], 'taguatinga': [-15.83, -48.06], 'macapa': [0.03, -51.07], 'maraba': [-5.37, -49.12], 'porto velho': [-8.76, -63.90],
  'rio branco': [-9.97, -67.81], 'xerem': [-22.60, -43.30], 'cascavel': [-24.96, -53.46], 'passo fundo': [-28.26, -52.41], 'juiz de fora': [-21.76, -43.35], 'feira de santana': [-12.27, -38.97],
  'campo grande': [-20.44, -54.65], 'petrolina': [-9.39, -40.50], 'anapolis': [-16.33, -48.95], 'aparecida de goiania': [-16.82, -49.24], 'vitoria': [-20.32, -40.34], 'cariacica': [-20.26, -40.42],
  'erechim': [-27.63, -52.27], 'santa maria': [-29.68, -53.81], 'rio grande': [-32.03, -52.10], 'jundiai': [-23.19, -46.88], 'piracicaba': [-22.73, -47.65], 'presidente prudente': [-22.12, -51.39],
  // South America (Libertadores / Sul-Americana)
  'buenos aires': [-34.60, -58.38], 'avellaneda': [-34.66, -58.37], 'la plata': [-34.92, -57.95], 'rosario': [-32.95, -60.64], 'cordoba': [-31.42, -64.18], 'mendoza': [-32.89, -68.84],
  'santiago del estero': [-27.78, -64.26], 'asuncion': [-25.26, -57.58], 'quito': [-0.18, -78.47], 'montevideo': [-34.90, -56.16], 'lima': [-12.05, -77.04], 'callao': [-12.06, -77.12],
  'caracas': [10.48, -66.90], 'santiago': [-33.45, -70.67], 'la paz': [-16.50, -68.15], 'el alto': [-16.50, -68.19], 'medellin': [6.24, -75.58], 'rancagua': [-34.17, -70.74],
  'bogota': [4.71, -74.07], 'cochabamba': [-17.39, -66.16], 'valencia': [10.16, -68.00], 'santa cruz': [-17.78, -63.18], 'cusco': [-13.53, -71.97], 'barranquilla': [10.96, -74.80],
  'ibague': [4.44, -75.23], 'arequipa': [-16.41, -71.54], 'cali': [3.45, -76.53], 'vina del mar': [-33.02, -71.55], 'pereira': [4.81, -75.69], 'coquimbo': [-29.95, -71.34],
  'concepcion': [-36.83, -73.05], 'ambato': [-1.24, -78.62], 'trujillo': [-8.11, -79.03], 'potosi': [-19.58, -65.75], 'manta': [-0.95, -80.72], 'manizales': [5.07, -75.52],
  'guayaquil': [-2.17, -79.92], 'barcelona': [10.13, -64.68], 'maturin': [9.75, -63.18], 'bucaramanga': [7.12, -73.12], 'talcahuano': [-36.72, -73.12], 'iquique': [-20.21, -70.15],
  'antofagasta': [-23.65, -70.40], 'montero': [-17.34, -63.25], 'merida': [8.59, -71.14], 'calama': [-22.46, -68.93], 'cuenca': [-2.90, -79.00], 'huancayo': [-12.07, -75.21],
  'maldonado': [-34.90, -54.95], 'pedro juan caballero': [-22.55, -55.73], 'tarija': [-21.53, -64.73], 'valledupar': [10.46, -73.25], 'riobamba': [-1.67, -78.65], 'chillan': [-36.61, -72.10],
  'san cristobal': [7.77, -72.22], 'barinas': [8.62, -70.21], 'la calera': [-32.79, -71.19], 'pasto': [1.21, -77.28], 'valparaiso': [-33.05, -71.62], 'machala': [-3.26, -79.96], 'melo': [-32.37, -54.18],
};

const norm = s => String(s || '').split(',')[0].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\./g, '').trim();

export function cityPos(name) {
  const k = norm(name);
  return C[k] || null;
}

// Great-circle distance in km (NaN when either city is unknown).
export function cityKm(a, b) {
  if (!a || !b) return Number.NaN;
  if (norm(a) === norm(b)) return 0;
  const p = cityPos(a), q = cityPos(b);
  if (!p || !q) return Number.NaN;
  const R = 6371, rad = Math.PI / 180;
  const dLat = (q[0] - p[0]) * rad, dLon = (q[1] - p[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p[0] * rad) * Math.cos(q[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
