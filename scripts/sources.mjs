// Public publisher feeds used to build docs/haberler.json. The website and
// Android app consume this shared generated feed rather than fetching RSS
// endpoints independently.

export const TURKISH_SOURCES = [
  { url: 'https://www.aa.com.tr/tr/rss/default?cat=guncel', name: 'Anadolu Ajansı', domain: 'aa.com.tr', defaultCategory: 'Gündem' },
  { url: 'https://www.aa.com.tr/tr/rss/default?cat=dunya', name: 'Anadolu Ajansı', domain: 'aa.com.tr', defaultCategory: 'Dünya' },
  { url: 'https://www.aa.com.tr/tr/rss/default?cat=spor', name: 'Anadolu Ajansı', domain: 'aa.com.tr', defaultCategory: 'Spor' },
  { url: 'https://www.aa.com.tr/tr/rss/default?cat=ekonomi', name: 'Anadolu Ajansı', domain: 'aa.com.tr', defaultCategory: 'Ekonomi' },
  { url: 'https://www.aa.com.tr/tr/rss/default?cat=bilim-teknoloji', name: 'Anadolu Ajansı', domain: 'aa.com.tr', defaultCategory: 'Bilim ve Teknoloji' },
  { url: 'https://www.ntv.com.tr/teknoloji.rss', name: 'NTV', domain: 'ntv.com.tr', defaultCategory: 'Teknoloji' },
  { url: 'https://www.hurriyet.com.tr/rss/anasayfa', name: 'Hürriyet', domain: 'hurriyet.com.tr', defaultCategory: 'Gündem' },
  { url: 'https://www.ntv.com.tr/gundem.rss', name: 'NTV', domain: 'ntv.com.tr', defaultCategory: 'Gündem' },
  { url: 'https://www.milliyet.com.tr/rss/rssnew/sondakikarss.xml', name: 'Milliyet', domain: 'milliyet.com.tr', defaultCategory: 'Son Dakika' },
  { url: 'https://www.milliyet.com.tr/rss/rssnew/gundemrss.xml', name: 'Milliyet', domain: 'milliyet.com.tr', defaultCategory: 'Gündem' },
  { url: 'https://www.milliyet.com.tr/rss/rssnew/dunyarss.xml', name: 'Milliyet', domain: 'milliyet.com.tr', defaultCategory: 'Dünya' },
  { url: 'https://www.milliyet.com.tr/rss/rssnew/ekonomirss.xml', name: 'Milliyet', domain: 'milliyet.com.tr', defaultCategory: 'Ekonomi' },
  { url: 'https://www.milliyet.com.tr/rss/rssnew/teknolojirss.xml', name: 'Milliyet', domain: 'milliyet.com.tr', defaultCategory: 'Teknoloji' },
  { url: 'https://www.sabah.com.tr/rss/anasayfa.xml', name: 'Sabah', domain: 'sabah.com.tr', defaultCategory: 'Gündem' },
  { url: 'https://www.cnnturk.com/feed/rss/all/news', name: 'CNN Türk', domain: 'cnnturk.com', defaultCategory: 'Gündem' },
  { url: 'https://www.haberturk.com/rss', name: 'Habertürk', domain: 'haberturk.com', defaultCategory: 'Gündem' },
  // TRT's public "Sitene Ekle" page documents the *_articles.rss endpoints.
  // Keep one publisher label while combining its topical feeds; the generator
  // still selects at most one fresh story per publisher in each round.
  { url: 'https://www.trthaber.com/manset_articles.rss', name: 'TRT Haber', domain: 'trthaber.com', defaultCategory: 'Gündem' },
  { url: 'https://www.trthaber.com/sondakika_articles.rss', name: 'TRT Haber', domain: 'trthaber.com', defaultCategory: 'Son Dakika' },
  { url: 'https://www.trthaber.com/turkiye_articles.rss', name: 'TRT Haber', domain: 'trthaber.com', defaultCategory: 'Gündem' },
  { url: 'https://www.trthaber.com/dunya_articles.rss', name: 'TRT Haber', domain: 'trthaber.com', defaultCategory: 'Dünya' },
  { url: 'https://www.trthaber.com/ekonomi_articles.rss', name: 'TRT Haber', domain: 'trthaber.com', defaultCategory: 'Ekonomi' },
  { url: 'https://www.trthaber.com/spor_articles.rss', name: 'TRT Haber', domain: 'trthaber.com', defaultCategory: 'Spor' },
  { url: 'https://www.trthaber.com/saglik_articles.rss', name: 'TRT Haber', domain: 'trthaber.com', defaultCategory: 'Sağlık' },
  { url: 'https://www.trthaber.com/bilim_teknoloji_articles.rss', name: 'TRT Haber', domain: 'trthaber.com', defaultCategory: 'Bilim ve Teknoloji' },
  { url: 'https://www.yenisafak.com/rss?xml=gundem', name: 'Yeni Şafak', domain: 'yenisafak.com', defaultCategory: 'Gündem' },
  { url: 'https://feeds.bbci.co.uk/turkce/rss.xml', name: 'BBC Türkçe', domain: 'bbc.com', defaultCategory: 'Dünya' },
  { url: 'https://rss.dw.com/xml/rss-tur-all', name: 'DW Türkçe', domain: 'dw.com', defaultCategory: 'Dünya' },
  { url: 'https://tr.euronews.com/rss', name: 'Euronews', domain: 'euronews.com', defaultCategory: 'Dünya' },
  // Additional active publisher feeds, smoke-checked against the RSS parser.
  { url: 'https://www.diken.com.tr/feed/', name: 'Diken', domain: 'diken.com.tr', defaultCategory: 'Gündem' },
  { url: 'https://medyascope.tv/feed/', name: 'Medyascope', domain: 'medyascope.tv', defaultCategory: 'Gündem' },
  { url: 'https://www.ntvspor.net/rss/anasayfa', name: 'NTV Spor', domain: 'ntvspor.net', defaultCategory: 'Spor' },
  { url: 'https://www.fotomac.com.tr/rss/anasayfa.xml', name: 'Fotomaç', domain: 'fotomac.com.tr', defaultCategory: 'Spor' },
  { url: 'https://webrazzi.com/feed', name: 'Webrazzi', domain: 'webrazzi.com', defaultCategory: 'Teknoloji' },
  { url: 'https://shiftdelete.net/feed', name: 'ShiftDelete', domain: 'shiftdelete.net', defaultCategory: 'Teknoloji' },
  { url: 'https://www.donanimhaber.com/rss/tum/', name: 'DonanımHaber', domain: 'donanimhaber.com', defaultCategory: 'Teknoloji' },
  { url: 'https://www.webtekno.com/rss.xml', name: 'Webtekno', domain: 'webtekno.com', defaultCategory: 'Teknoloji' },
  { url: 'https://www.technopat.net/feed/', name: 'Technopat', domain: 'technopat.net', defaultCategory: 'Teknoloji' },
  { url: 'https://www.bloomberght.com/rss', name: 'Bloomberg HT', domain: 'bloomberght.com', defaultCategory: 'Ekonomi' },
  { url: 'https://www.ekonomidunya.com/rss', name: 'Ekonomi Dünya', domain: 'ekonomidunya.com', defaultCategory: 'Ekonomi' },
].map((s) => ({ ...s, lang: 'tr' }));

export const INTERNATIONAL_SOURCES = [
  { url: 'https://feeds.abcnews.com/abcnews/internationalheadlines', name: 'ABC News', domain: 'abcnews.go.com', defaultCategory: 'World' },
  // VOA publishes these regional RSS feeds directly from its official feed page.
  { url: 'https://www.voanews.com/api/z-botl-vomx-tpertmq', name: 'VOA Africa', domain: 'voanews.com', defaultCategory: 'World' },
  { url: 'https://www.voanews.com/api/zjbovl-vomx-tpebvmr', name: 'VOA Europe', domain: 'voanews.com', defaultCategory: 'World' },
  { url: 'https://www.voanews.com/api/zoripl-vomx-tpeptmm', name: 'VOA Americas', domain: 'voanews.com', defaultCategory: 'World' },
  { url: 'http://feeds.bbci.co.uk/news/world/rss.xml', name: 'BBC News', domain: 'bbc.com', defaultCategory: 'World' },
  { url: 'https://www.aljazeera.com/xml/rss/all.xml', name: 'Al Jazeera', domain: 'aljazeera.com', defaultCategory: 'World' },
  { url: 'https://www.theguardian.com/world/rss', name: 'The Guardian', domain: 'theguardian.com', defaultCategory: 'World' },
  { url: 'http://rss.cnn.com/rss/edition_world.rss', name: 'CNN International', domain: 'cnn.com', defaultCategory: 'World' },
  { url: 'https://feeds.skynews.com/feeds/rss/world.xml', name: 'Sky News', domain: 'skynews.com', defaultCategory: 'World' },
  { url: 'https://www.france24.com/en/rss', name: 'France 24', domain: 'france24.com', defaultCategory: 'World' },
  { url: 'https://feeds.npr.org/1004/rss.xml', name: 'NPR', domain: 'npr.org', defaultCategory: 'World' },
  { url: 'https://rss.dw.com/xml/rss-en-world', name: 'DW English', domain: 'dw.com', defaultCategory: 'World' },
  { url: 'https://www.rfi.fr/en/rss', name: 'RFI English', domain: 'rfi.fr', defaultCategory: 'World' },
].map((s) => ({ ...s, lang: 'en' }));

export const ALL_SOURCES = [...TURKISH_SOURCES, ...INTERNATIONAL_SOURCES];

export function iconUrlFor(domain) {
  return `https://www.google.com/s2/favicons?sz=64&domain=${domain}`;
}
