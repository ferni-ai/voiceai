const syntaxHighlight = require('@11ty/eleventy-plugin-syntaxhighlight');
const { registerBlogImages } = require('./lib/blog-images');

// ============================================
// I18N CONFIGURATION
// ============================================

// Load translation files
const translations = {
  en: require('./src/_data/i18n/en.json'),
  'en-GB': require('./src/_data/i18n/en-GB.json'),
  es: require('./src/_data/i18n/es.json'),
  fr: require('./src/_data/i18n/fr.json'),
  de: require('./src/_data/i18n/de.json'),
  ja: require('./src/_data/i18n/ja.json'),
  ko: require('./src/_data/i18n/ko.json'),
  'zh-Hans': require('./src/_data/i18n/zh-Hans.json'),
  'zh-Hant': require('./src/_data/i18n/zh-Hant.json'),
  ar: require('./src/_data/i18n/ar.json'),
  he: require('./src/_data/i18n/he.json'),
};

// Supported locales with metadata
const locales = [
  { code: 'en', name: 'English (US)', nativeName: 'English', flag: '🇺🇸', direction: 'ltr', default: true },
  { code: 'en-GB', name: 'English (UK)', nativeName: 'English', flag: '🇬🇧', direction: 'ltr', default: false },
  { code: 'es', name: 'Spanish', nativeName: 'Español', flag: '🇪🇸', direction: 'ltr', default: false },
  { code: 'fr', name: 'French', nativeName: 'Français', flag: '🇫🇷', direction: 'ltr', default: false },
  { code: 'de', name: 'German', nativeName: 'Deutsch', flag: '🇩🇪', direction: 'ltr', default: false },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', flag: '🇯🇵', direction: 'ltr', default: false },
  { code: 'ko', name: 'Korean', nativeName: '한국어', flag: '🇰🇷', direction: 'ltr', default: false },
  { code: 'zh-Hans', name: 'Chinese (Simplified)', nativeName: '简体中文', flag: '🇨🇳', direction: 'ltr', default: false },
  { code: 'zh-Hant', name: 'Chinese (Traditional)', nativeName: '繁體中文', flag: '🇹🇼', direction: 'ltr', default: false },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', flag: '🇸🇦', direction: 'rtl', default: false },
  { code: 'he', name: 'Hebrew', nativeName: 'עברית', flag: '🇮🇱', direction: 'rtl', default: false },
];

const defaultLocale = 'en';

/**
 * Get a nested value from an object using dot notation
 */
function getNestedValue(obj, path) {
  const keys = path.split('.');
  let current = obj;
  for (const key of keys) {
    if (current === null || current === undefined) return undefined;
    current = current[key];
  }
  return current;
}

module.exports = function (eleventyConfig) {
  // Syntax highlighting for code blocks
  eleventyConfig.addPlugin(syntaxHighlight);

  // Responsive AVIF/WebP blog images and og:image crops (lib/blog-images.js)
  registerBlogImages(eleventyConfig);

  // ============================================
  // I18N FILTERS AND GLOBALS
  // ============================================

  // Add translations as global data
  eleventyConfig.addGlobalData('i18n', translations);
  eleventyConfig.addGlobalData('translations', translations);
  eleventyConfig.addGlobalData('locales', locales);
  eleventyConfig.addGlobalData('defaultLocale', defaultLocale);

  // Translation filter: {{ 'hero.headline' | t }}
  // Uses page.locale if set, otherwise defaults to 'en'
  eleventyConfig.addFilter('t', function (key) {
    const locale = this.ctx?.locale || this.ctx?.page?.locale || defaultLocale;
    const translation = translations[locale];
    if (!translation) {
      console.warn(`[i18n] Missing locale: ${locale}`);
      return getNestedValue(translations[defaultLocale], key) || key;
    }
    const value = getNestedValue(translation, key);
    if (value === undefined) {
      console.warn(`[i18n] Missing key: ${key} in locale: ${locale}`);
      return getNestedValue(translations[defaultLocale], key) || key;
    }
    return value;
  });

  // Localized URL filter: {{ '/pricing/' | localizeUrl }}
  eleventyConfig.addFilter('localizeUrl', function (url) {
    const locale = this.ctx?.locale || this.ctx?.page?.locale || defaultLocale;
    if (locale === defaultLocale) return url;
    return `/${locale}${url}`;
  });

  // Get locale name filter
  eleventyConfig.addFilter('localeName', function (code) {
    const locale = locales.find(l => l.code === code);
    return locale ? locale.name : code;
  });

  // Check if locale is RTL
  eleventyConfig.addFilter('isRTL', function (code) {
    const locale = locales.find(l => l.code === code);
    return locale ? locale.direction === 'rtl' : false;
  });

  // ============================================
  // PASSTHROUGH COPY - Static files to _site
  // ============================================

  // CSS - new modular architecture from src/css
  eleventyConfig.addPassthroughCopy({'src/css': 'css'});
  
  // Legacy CSS (for backwards compatibility during migration)
  eleventyConfig.addPassthroughCopy({'css': 'css-legacy'});
  
  // JS - including new hero-demo.js
  eleventyConfig.addPassthroughCopy({'src/js': 'js'});

  // Self-hosted fonts (css/fonts.css): woff2 files and their OFL licences
  eleventyConfig.addPassthroughCopy({'src/fonts': 'fonts'});
  
  // Audio and video: the media files only. A folder copy also published the
  // README and design notes kept next to them (.eleventyignore doesn't apply
  // to passthrough copies).
  eleventyConfig.addPassthroughCopy({'src/audio/*.{mp3,ogg,wav,webm}': 'audio'});
  eleventyConfig.addPassthroughCopy('videos/**/*.{mp4,webm,vtt,jpg,png}');

  // Images - copy specific items (excluding large sequence folder - we use video instead)
  eleventyConfig.addPassthroughCopy('images/*.jpg');
  eleventyConfig.addPassthroughCopy('images/*.png');
  eleventyConfig.addPassthroughCopy('images/*.svg');
  eleventyConfig.addPassthroughCopy('images/generated/hero/hero-zen-garden.jpg'); // the one generated image a page uses; drafts stay out
  eleventyConfig.addPassthroughCopy('images/avatars');
  eleventyConfig.addPassthroughCopy('images/stock-lifestyle/*.{jpg,jpeg,png,webp,avif}');
  eleventyConfig.addPassthroughCopy('images/testimonials');
  eleventyConfig.addPassthroughCopy('images/sequence');
  eleventyConfig.addPassthroughCopy('images/blog');
  eleventyConfig.addPassthroughCopy('images/building');
  eleventyConfig.addPassthroughCopy('images/dev-blog');

  // Brand icons and logo live in src/images/ (favicons, touch icon, logo, PWA icons).
  // Copied by extension so the moodboard .html files there stay templates.
  eleventyConfig.addPassthroughCopy({'src/images/*.ico': 'images'});
  eleventyConfig.addPassthroughCopy({'src/images/*.png': 'images'});
  eleventyConfig.addPassthroughCopy({'src/images/*.svg': 'images'});
  // Alias for the Organization logo path in the story-brand JSON-LD.
  eleventyConfig.addPassthroughCopy({'src/images/logo.png': 'images/ferni-logo.png'});

  // Developers directory
  eleventyConfig.addPassthroughCopy('developers');

  // Downloads - DMG, installers, etc.
  eleventyConfig.addPassthroughCopy({'src/downloads': 'downloads'});

  // SEO files: robots.txt and sitemap.xml are generated from src/*.njk.
  // IndexNow key (public by design): blog-publish-check.yml submits new posts with it
  eleventyConfig.addPassthroughCopy('indexnow-key.txt');

  // UCP agent profile (Shopify catalog search), served at /.well-known/ucp/agent-profile.json
  // by a firebase.json rewrite: hosting's ignore list drops dotfiles like .well-known/.
  eleventyConfig.addPassthroughCopy('ucp/agent-profile.json');

  // PWA files (source of truth lives in src/manifest.json)
  eleventyConfig.addPassthroughCopy({'src/manifest.json': 'manifest.json'});
  eleventyConfig.addPassthroughCopy('sw.js');

  // Watch for changes
  eleventyConfig.addWatchTarget('css/');
  eleventyConfig.addWatchTarget('js/');
  eleventyConfig.addWatchTarget('src/');

  // ============================================
  // FILTERS
  // ============================================

  // Add current year filter
  eleventyConfig.addFilter('year', () => new Date().getFullYear());

  // RSS date filter (ISO 8601 format for Atom feeds)
  eleventyConfig.addFilter('rssDate', (dateObj) => {
    if (!dateObj) return '';
    const date = (dateObj === 'now') ? new Date() : new Date(dateObj);
    if (isNaN(date.getTime())) return '';
    return date.toISOString();
  });

  // Add date formatting filter
  eleventyConfig.addFilter('date', (dateObj, format) => {
    if (!dateObj) return '';

    // Handle 'now' as current date
    const date = (dateObj === 'now') ? new Date() : new Date(dateObj);

    // Check for invalid date
    if (isNaN(date.getTime())) return '';

    const months = ['January', 'February', 'March', 'April', 'May', 'June',
                    'July', 'August', 'September', 'October', 'November', 'December'];
    const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                         'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    if (format === 'yyyy') {
      return date.getFullYear().toString();
    } else if (format === 'MMMM d, yyyy') {
      return `${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
    } else if (format === 'MMM d, yyyy') {
      return `${monthsShort[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
    } else if (format === 'Y-m-d' || format === 'yyyy-MM-dd') {
      // W3C date for sitemap <lastmod>, in UTC so it matches the source date
      return date.toISOString().slice(0, 10);
    }
    return date.toLocaleDateString();
  });

  // Truncate filter for excerpts
  eleventyConfig.addFilter('truncate', (str, length) => {
    if (!str) return '';
    if (str.length <= length) return str;
    return str.slice(0, length) + '...';
  });

  // URL encode filter
  eleventyConfig.addFilter('urlencode', (str) => {
    return encodeURIComponent(str || '');
  });

  // Add navigation highlight helper
  eleventyConfig.addFilter('isActive', (url, currentUrl) => {
    return url === currentUrl ? 'active' : '';
  });

  // Slice filter for arrays
  eleventyConfig.addFilter('slice', (arr, start, end) => {
    if (!arr) return [];
    return arr.slice(start, end);
  });

  // ============================================
  // COLLECTIONS
  // ============================================

  // Blog posts collection (sorted by date)
  eleventyConfig.addCollection('posts', function (collectionApi) {
    return collectionApi
      .getFilteredByGlob('src/blog/*.md')
      .sort((a, b) => new Date(a.date) - new Date(b.date));
  });

  // Team members collection
  eleventyConfig.addCollection('teamMember', function (collectionApi) {
    return collectionApi.getFilteredByGlob('src/team/*.md');
  });

  // Developer docs collection (sorted by order)
  eleventyConfig.addCollection('docs', function (collectionApi) {
    return collectionApi
      .getFilteredByGlob('src/developers/*.md')
      .sort((a, b) => (a.data.order || 99) - (b.data.order || 99));
  });

  // Developer blog posts collection (sorted by date, newest first)
  eleventyConfig.addCollection('devPosts', function (collectionApi) {
    return collectionApi
      .getFilteredByGlob('src/dev-blog/*.md')
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  });

  return {
    dir: {
      input: 'src',
      output: '_site',
      includes: '_includes',
      data: '_data',
    },
    templateFormats: ['njk', 'md', 'html'],
    markdownTemplateEngine: 'njk',
    htmlTemplateEngine: 'njk',
  };
};
