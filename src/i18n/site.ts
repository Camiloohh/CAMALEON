import type { AppLocale } from './translations';

export const origin = 'https://camaleon.camiloh.co';
export const siteName = 'Camaleon Studio';
export const pages = {
  es: {
    path: '/',
    language: 'Español',
    region: 'es_CO',
    heading: 'Editor de fotos online',
    title: 'Camaleon Studio | Editor de fotos online gratis con capas',
    description:
      'Edita fotos y archivos PSD en tu navegador con capas, máscaras, Camera Raw e IA local. Crea gráficos vectoriales y exporta en PNG, PDF o TIFF.',
    guide: 'Guía rápida de Camaleon',
    tips: [
      [
        'Editar una foto',
        'Abre una imagen o un PSD. Usa las capas y máscaras para ajustar una zona o abre Camera Raw desde Filtro para corregir la luz y el color.',
      ],
      [
        'Crear un diseño',
        'Elige una plantilla o crea un lienzo. Combina imágenes, texto y formas vectoriales en capas independientes.',
      ],
      [
        'Guardar y compartir',
        'Guarda un proyecto .cami para conservar las capas. Exporta en PNG o WebP para la web, PDF para impresión y EXR para HDR.',
      ],
    ],
  },
  en: {
    path: '/en/',
    language: 'English',
    region: 'en_US',
    heading: 'Online photo editor',
    title: 'Camaleon Studio | Free Online Photo Editor with Layers',
    description:
      'Edit photos and PSD files in your browser with layers, masks, Camera Raw and local AI. Create vector graphics and export to PNG, PDF or TIFF.',
    guide: 'Camaleon quick guide',
    tips: [
      [
        'Edit a photo',
        'Open an image or PSD file. Use layers and masks to adjust one area or open Camera Raw from the Filter menu to correct light and color.',
      ],
      [
        'Create a design',
        'Choose a template or start with a blank canvas. Combine images, text and vector shapes on separate layers.',
      ],
      [
        'Save and share',
        'Save a .cami project to keep your layers editable. Export to PNG or WebP for the web, PDF for print or EXR for HDR.',
      ],
    ],
  },
} as const;

export function otherLanguage(locale: AppLocale) {
  return locale === 'es' ? 'en' : 'es';
}

// The production HTML and in-app language switch use the same public metadata.
export function pageMetadata(locale: AppLocale) {
  const { title, description, path, region } = pages[locale];
  const url = origin + path;
  const image = origin + '/camaleon-studio.jpg';
  const alt =
    locale === 'es'
      ? 'Camaleon Studio, editor de fotos y gráficos'
      : 'Camaleon Studio photo and graphics editor';
  return {
    title,
    url,
    names: {
      description,
      'twitter:card': 'summary_large_image',
      'twitter:title': title,
      'twitter:description': description,
      'twitter:image': image,
      'twitter:image:alt': alt,
    },
    properties: {
      'og:site_name': siteName,
      'og:type': 'website',
      'og:title': title,
      'og:description': description,
      'og:url': url,
      'og:locale': region,
      'og:locale:alternate': pages[otherLanguage(locale)].region,
      'og:image': image,
      'og:image:type': 'image/jpeg',
      'og:image:width': '1200',
      'og:image:height': '630',
      'og:image:alt': alt,
    },
    graph: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          '@id': origin + '/#website',
          url: origin + '/',
          name: siteName,
          alternateName: 'Camaleon',
          inLanguage: ['es', 'en'],
        },
        {
          '@type': 'WebApplication',
          '@id': url + '#app',
          name: siteName,
          url,
          description,
          image,
          inLanguage: locale,
          isPartOf: { '@id': origin + '/#website' },
          applicationCategory: 'DesignApplication',
          operatingSystem: 'Any',
          browserRequirements: 'JavaScript',
          isAccessibleForFree: true,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          license: 'https://www.apache.org/licenses/LICENSE-2.0',
          sameAs: 'https://github.com/Camiloohh/CAMALEON',
        },
      ],
    },
  };
}
