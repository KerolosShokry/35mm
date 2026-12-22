/* ============================================================
   35mm (35mm) — تطبيق البث
   الكتالوج: TMDB عبر وسيط الخادم المحلي (/api/tmdb/*)
   البث: مجمّع مصادر VOD (MacCMS → m3u8) عبر /api/vod/resolve + بروكسي موقّع،
   والتشغيل عبر hls.js (مُضمّن محلياً) مع مشغّل مخصص.
   ============================================================ */
(() => {
  'use strict';

  /* ======================= الإعدادات ======================= */
  // أصل الـ API: '' = نفس النطاق (/api)، أو عنوان خادم Node من config.js / تجاوز ?api=
  // يسمح برفع الواجهة على استضافة ثابتة (PHP/HTML) وتشغيل server.js على استضافة Node مستقلة.
  const API_ROOT = (() => {
    const clean = (s) => {
      s = String(s == null ? '' : s).trim().replace(/\/+$/, '').replace(/\/api$/i, '');
      return /^https?:\/\/[^/\s]+/i.test(s) ? s : '';
    };
    const isLocal = /^(localhost|127\.0\.0\.1|\[\:\:1\])$/i.test(location.hostname || '');
    const LS_KEY = 'cinemana.apiBase.v1';
    let base = '';
    if (isLocal) {
      try {
        if (/[?&]api=/.test(location.search)) {
          const c = clean(new URLSearchParams(location.search).get('api'));
          if (c) localStorage.setItem(LS_KEY, c); else localStorage.removeItem(LS_KEY);
          base = c;
        }
      } catch (e) { /* تجاهل */ }
    }
    if (!base && window.CINEMANA_CONFIG) base = clean(window.CINEMANA_CONFIG.apiBase);
    if (!base && isLocal) { try { base = clean(localStorage.getItem(LS_KEY)); } catch (e) { /* تجاهل */ } }
    return base;
  })();
  const API = API_ROOT + '/api';
  const TMDB_WEB = 'https://www.themoviedb.org';
  const ROWS = 24;
  const HOME_ROWS = 12;
  const LS_WL = 'cinemana.watchlist.v2';
  const LS_PG = 'cinemana.progress.v2';
  const LS_LANG = 'cinemana.lang.v1';
  const LS_SUB_PREF = 'cinemana.subpref.v1';
  const LS_PP = 'cinemana.player.v1';
  const IDB_NAME = 'cinemana-subs';
  const IDB_STORE = 'translated';

  /* ======================= اللغات (English default / العربية) ======================= */
  let LANG = 'en';
  const I18N = {
    en: {
      brandName: '35mm', brandAria: '35mm — Home',
      titleHome: '35mm | Watch Movies & TV Series Free', titleMovies: 'Movies | 35mm',
      titleSeries: 'TV Series | 35mm', titleWatchlist: 'My List | 35mm', titleSearch: 'Search | 35mm',
      titleRankings: 'Rankings | 35mm', titlePrivacy: 'Privacy Policy | 35mm', titleTerms: 'Terms of Use | 35mm',
      navPrivacy: 'Privacy Policy', navTerms: 'Terms of Use', legalNav: 'Legal',
      metaDesc: '35mm: stream trending movies and full TV series free in your browser — catalog by TMDB, streams aggregated from open VOD sources.',
      openMenu: 'Open menu', closeMenu: 'Close menu', menu: 'Menu', mainNav: 'Main navigation',
      navHome: 'Home', navMovies: 'Movies', navSeries: 'TV Series', navRankings: 'Rankings', navWatchlist: 'My List',
      sideFoot: 'Free streaming · catalog by TMDB',
      searchPh: 'Search for a movie or TV series...', searchAria: 'Search', searchSubmit: 'Search',
      searchClear: 'Clear search', searchClose: 'Close search', watchlistAria: 'My List',
      langSwitch: 'العربية', langAria: 'Switch to Arabic',
      noscript: 'This site needs JavaScript to show movies and TV series.',
      footNote: 'Catalog data from TMDB. Streams are aggregated from third-party sources — 35mm hosts no video files.',
      footCopy: '© 2026 35mm',
      gAll: 'All', gAction: 'Action', gAdventure: 'Adventure', gScifi: 'Sci-Fi', gComedy: 'Comedy', gDrama: 'Drama',
      gAnimation: 'Animation', gThriller: 'Thriller', gCrime: 'Crime', gMystery: 'Mystery', gHorror: 'Horror', gRomance: 'Romance',
      sortTrending: 'Most Popular', sortRating: 'Top Rated', sortRecent: 'Newest',
      tagMovie: 'Movie', tagSeries: 'TV Series', seriesShort: 'Series', typeMovie: 'Movie', typeSeries: 'TV series',
      catSeries: 'TV series', catMovie: 'Movie', views: '{v} votes', viewsOne: '{v} vote',
      saveAdd: 'Add to My List', saveRemove: 'Remove from My List', saveIn: 'In My List', saveAria: 'Save to My List',
      toastAdded: 'Added to My List', toastRemoved: 'Removed from My List',
      episodeN: 'Episode {n}', partN: 'Part {n}', oneEpisode: '1 episode', nEpisodes: '{n} episodes', nParts: '{n} parts',
      emptyTitle: 'No matching results', emptyText: 'Try different search terms or pick another category.',
      loadErrTitle: "Couldn't load content", loadErrText: 'Check your internet connection and try again.',
      loadingMore: 'Loading…', loadMore: 'Load more', endList: "You've reached the end of the list — {n} results",
      shownOf: 'Showing {a} of {b}', resultsN: '{n} results', resultsOne: '{n} result', noResults: 'No results',
      unexpectedResp: 'Unexpected response from the service', loading: 'Loading…',
      nextEp: 'Next episode', closePlayer: 'Close player', play: 'Play', fallTitle: "Couldn't play the video",
      fallText: 'The source may be busy or temporarily unavailable. Try again or open the original source.',
      retry: 'Retry', openSource: 'Open original source', sourceLink: 'View on TMDB ↗', epsAria: 'Episodes',
      unavailableTitle: "This title isn't available to watch right now",
      unavailableText: "We couldn't find a playable source for this title; it may not be in the VOD index yet or the sources are busy.",
      playErrTitle: "Couldn't play this video",
      playErrText: 'The source may be busy or temporarily unavailable. Try again or pick another title.',
      defaultDesc: 'Stream it now in HD from the best available source.',
      featured: 'Featured', watchNow: 'Watch Now', heroDotsAria: 'Featured slides', heroAria: 'Featured content',
      dotAria: 'Slide {n}: {title}', continueTitle: 'Continue Watching', continueMeta: 'Pick up where you left off',
      secMovies: 'Trending Movies', secMoviesLink: 'View all movies', secSeries: 'Trending TV Series',
      secSeriesLink: 'View all series', secRecent: 'New Releases', secRecentLink: 'Browse more',
      secNewSeries: 'New TV Series', secNewSeriesLink: 'Browse more',
      secTopMovies: 'Top Rated Movies', secTopMoviesLink: 'View all top rated', secTopSeries: 'Top Rated TV Series', secTopSeriesLink: 'View all top rated',
      homeErrTitle: "Couldn't connect to the content service", homeErrText: 'Check your internet connection and try again.',
      configErrTitle: 'Content service is not configured',
      configErrText: 'Add the TMDB API key to the server environment variables, then redeploy or restart the server.',
      moviesTitle: 'Movies', seriesTitle: 'TV Series',
      moviesSeo: 'Trending and top-rated feature films from TMDB, ready to stream right in your browser.',
      seriesSeo: 'Popular TV series with full seasons and episodes — pick a show and start watching right away.',
      genresAria: 'Categories', sortAria: 'Sort results', catalogMovies: 'Movies', catalogSeries: 'TV Series',
      rankingsTitle: 'Rankings', rankingsSeo: 'The most popular movies and TV series for every year since 1970, ranked by TMDB popularity. Pick a year and a category to browse the full catalog.',
      yearLabel: 'Year', rankHeading: '{year} · {name}', rankAria: 'Rank {n}',
      rankEmptyTitle: 'No rankings found for {year}', rankEmptyText: 'Try another year or category.',
      searchTitle: 'Search', searchSeoEmpty: 'Type a movie or TV series name in the search bar above to find it.',
      searchEmptyTitle: 'Search 35mm', searchEmptyText: 'Movies and full TV series in one place.',
      searchResultsTitle: 'Search results for “{q}”', searchSeo: 'Search results across movies and TV series available to stream instantly.',
      wlTitle: 'My List', wlSeo: 'Movies and TV series you saved to watch later — stored in your browser.',
      wlEmptyTitle: 'Your list is empty so far',
      wlEmptyText: 'Click the save icon next to any movie or TV series to add it here and watch it later.',
      browseMovies: 'Browse movies', wlSavedTitle: 'Saved', itemCount: '{n} items', itemCountOne: '{n} item',
      // Title detail page
      titleDetails: '{title} | 35mm', moreInfo: 'More info', back: 'Back',
      continueWatching: 'Continue Watching', resumeFrom: 'Resume from {label}', watchedPct: '{p}% watched',
      aboutTitle: 'Storyline', detailsTitle: 'Details', episodesTitle: 'Episodes', partsTitle: 'Parts', typeLabel: 'Type',
      seasonN: 'Season {n}', episodesCount: '{n} episodes', episodesOne: '{n} episode', partsCount: '{n} parts', partsOne: '{n} part', episodeNum: 'Episode {n}',
      filterEps: 'Filter episodes…', totalEps: 'Episodes', subtitlesLabel: 'Subtitles',
      subsAvailable: 'English (+ Arabic translation)', subsUnavailable: 'Not available', subsEnAr: 'English & Arabic', subsInfo: 'Subtitles: {v}',
      director: 'Director', creator: 'Creator', releaseDate: 'Release date', runtime: 'Runtime',
      genres: 'Genres', language: 'Language', quality: 'Quality', colorLabel: 'Color', studio: 'Studio',
      sourceLabel: 'Source', viewsLabel: 'Votes', ratingLabel: 'Rating', totalTime: 'Total length',
      statusLabel: 'Status', countryLabel: 'Country', cast: 'Cast', seasonWord: 'Season', seasonsWord: 'Seasons',
      bwLabel: 'Black & white', colorLabel2: 'Color', notAvailable: '—',
      titleNotFound: 'Title not found',
      titleNotFoundText: "We couldn't find this title. It may have been removed or the link is incorrect.",
      relatedTitle: 'More Like This', fullMovie: 'Full movie', playNow: 'Play',
      readMore: 'Read more', readLess: 'Show less',
      // Player controls
      playAria: 'Play', pauseAria: 'Pause', prevEp: 'Previous episode', back10: 'Back 10 seconds',
      fwd10: 'Forward 10 seconds', muteAria: 'Mute', unmuteAria: 'Unmute', volAria: 'Volume',
      seekAria: 'Seek', settingsAria: 'Settings', speedTitle: 'Playback speed', speedNormal: 'Normal',
      pipAria: 'Picture in picture', fsAria: 'Fullscreen', fsExitAria: 'Exit fullscreen',
      nowPlaying: 'Now playing', upNext: 'Up next', epInProgress: 'In progress · {p}%',
      // Subtitles
      subsAria: 'Subtitles', subsOff: 'Off', subsOrig: 'English (original)',
      subsAr: 'Arabic (auto-translated)', subsArOriginal: 'Arabic (original)', subsAuto: 'Translated automatically',
      subsNoneVideo: 'No subtitles available for this video', subsLoadFail: "Couldn't load subtitles for this video",
      subsTranslating: 'Translating subtitles… {p}%', subsTranslatingShort: 'Translating…',
      subsTransFail: 'Translation is unavailable right now — showing original subtitles instead.',
      subsSync: 'Timing', subsReset: 'Reset timing',
      switchedSource: 'Switched to backup source ({s})',
    },
    ar: {
      brandName: '35mm', brandAria: '35mm — الرئيسية',
      titleHome: '35mm | مشاهدة أفلام ومسلسلات مجاناً', titleMovies: 'أفلام | 35mm',
      titleSeries: 'مسلسلات | 35mm', titleWatchlist: 'قائمتي | 35mm', titleSearch: 'بحث | 35mm',
      titleRankings: 'الترتيب | 35mm', titlePrivacy: 'سياسة الخصوصية | 35mm', titleTerms: 'شروط الاستخدام | 35mm',
      navPrivacy: 'سياسة الخصوصية', navTerms: 'شروط الاستخدام', legalNav: 'روابط قانونية',
      metaDesc: '35mm: شاهد الأفلام الرائجة والمسلسلات كاملة مجاناً داخل متصفحك — الكتالوج من TMDB والمصادر مجمّعة من خدمات VOD مفتوحة.',
      openMenu: 'فتح القائمة', closeMenu: 'إغلاق القائمة', menu: 'القائمة', mainNav: 'التنقل الرئيسي',
      navHome: 'الرئيسية', navMovies: 'أفلام', navSeries: 'مسلسلات', navRankings: 'الترتيب', navWatchlist: 'قائمتي',
      sideFoot: 'بث مجاني · الكتالوج من TMDB',
      searchPh: 'ابحث عن فيلم أو مسلسل...', searchAria: 'بحث', searchSubmit: 'ابحث',
      searchClear: 'مسح البحث', searchClose: 'إغلاق البحث', watchlistAria: 'قائمتي',
      langSwitch: 'English', langAria: 'Switch to English',
      noscript: 'يتطلب هذا الموقع تشغيل JavaScript لعرض الأفلام والمسلسلات.',
      footNote: 'بيانات الكتالوج من TMDB، والبث مجمّع من مصادر خارجية — 35mm لا تستضيف أي ملفات فيديو.',
      footCopy: '© 2026 35mm',
      gAll: 'الكل', gAction: 'أكشن', gAdventure: 'مغامرة', gScifi: 'خيال علمي', gComedy: 'كوميديا', gDrama: 'دراما',
      gAnimation: 'أنيميشن', gThriller: 'إثارة', gCrime: 'جريمة', gMystery: 'غموض', gHorror: 'رعب', gRomance: 'رومانسي',
      sortTrending: 'الأكثر رواجاً', sortRating: 'الأعلى تقييماً', sortRecent: 'الأحدث',
      tagMovie: 'فيلم', tagSeries: 'مسلسل', seriesShort: 'مسلسل', typeMovie: 'فيلم', typeSeries: 'مسلسل',
      catSeries: 'مسلسل تلفزيوني', catMovie: 'فيلم', views: '{v} صوت', viewsOne: '{v} صوت',
      saveAdd: 'أضف إلى قائمتي', saveRemove: 'إزالة من قائمتي', saveIn: 'في قائمتي', saveAria: 'حفظ في قائمتي',
      toastAdded: 'تمت الإضافة إلى قائمتي', toastRemoved: 'تمت الإزالة من قائمتي',
      episodeN: 'الحلقة {n}', partN: 'الجزء {n}', oneEpisode: 'حلقة واحدة', nEpisodes: '{n} حلقة', nParts: '{n} مقاطع',
      emptyTitle: 'لا توجد نتائج مطابقة', emptyText: 'جرّب كلمات بحث أخرى أو غيّر التصنيف.',
      loadErrTitle: 'تعذّر تحميل المحتوى', loadErrText: 'تأكد من اتصالك بالإنترنت ثم أعد المحاولة.',
      loadingMore: 'جارٍ التحميل…', loadMore: 'تحميل المزيد', endList: 'لقد وصلت إلى نهاية القائمة — {n} نتيجة',
      shownOf: 'عرض {a} من {b}', resultsN: '{n} نتيجة', resultsOne: '{n} نتيجة', noResults: 'لا توجد نتائج',
      unexpectedResp: 'استجابة غير متوقعة من الخدمة', loading: 'جارٍ التحميل…',
      nextEp: 'الحلقة التالية', closePlayer: 'إغلاق المشغّل', play: 'تشغيل', fallTitle: 'تعذّر تشغيل الفيديو',
      fallText: 'قد يكون المصدر مشغولاً أو غير متاح مؤقتاً. جرّب إعادة المحاولة أو افتح المصدر الأصلي.',
      retry: 'إعادة المحاولة', openSource: 'فتح المصدر الأصلي', sourceLink: 'عرض على TMDB ↗', epsAria: 'الحلقات',
      unavailableTitle: 'هذا المحتوى غير متاح للمشاهدة حالياً',
      unavailableText: 'لم نعثر على مصدر تشغيل صالح لهذا العنصر؛ قد لا يكون متوفراً في فهرس VOD بعد أو أن المصادر مشغولة.',
      playErrTitle: 'تعذّر تشغيل هذا الفيديو',
      playErrText: 'قد يكون المصدر مشغولاً أو غير متاح مؤقتاً. جرّب إعادة المحاولة أو اختر محتوى آخر.',
      defaultDesc: 'شاهده الآن بجودة عالية من أفضل مصدر متاح.',
      featured: 'مميز', watchNow: 'شاهد الآن', heroDotsAria: 'شرائح المحتوى المميز', heroAria: 'محتوى مميز',
      dotAria: 'الشريحة {n}: {title}', continueTitle: 'متابعة المشاهدة', continueMeta: 'أكمل من حيث توقفت',
      secMovies: 'أفلام رائجة', secMoviesLink: 'عرض كل الأفلام', secSeries: 'مسلسلات رائجة',
      secSeriesLink: 'عرض كل المسلسلات', secRecent: 'أحدث الإضافات', secRecentLink: 'تصفح المزيد',
      secNewSeries: 'أحدث المسلسلات', secNewSeriesLink: 'تصفح المزيد',
      secTopMovies: 'أعلى الأفلام تقييماً', secTopMoviesLink: 'عرض الأعلى تقييماً', secTopSeries: 'أعلى المسلسلات تقييماً', secTopSeriesLink: 'عرض الأعلى تقييماً',
      homeErrTitle: 'تعذّر الاتصال بخدمة المحتوى', homeErrText: 'تأكد من اتصالك بالإنترنت ثم أعد المحاولة.',
      configErrTitle: 'خدمة المحتوى غير مهيأة',
      configErrText: 'أضف مفتاح TMDB إلى متغيرات بيئة الخادم ثم أعد النشر أو التشغيل.',
      moviesTitle: 'أفلام', seriesTitle: 'مسلسلات',
      moviesSeo: 'أفلام رائجة وأعلى تقييماً من TMDB، جاهزة للمشاهدة الفورية داخل متصفحك.',
      seriesSeo: 'مسلسلات تلفزيونية رائجة بمواسمها وحلقاتها الكاملة — اختر المسلسل وابدأ المشاهدة فوراً.',
      genresAria: 'التصنيفات', sortAria: 'ترتيب النتائج', catalogMovies: 'أفلام', catalogSeries: 'مسلسلات',
      rankingsTitle: 'الترتيب', rankingsSeo: 'أكثر الأفلام والمسلسلات رواجاً لكل سنة منذ 1970، مرتّبة حسب الشعبية على TMDB. اختر السنة والتصنيف لتصفح الكتالوج كاملاً.',
      yearLabel: 'السنة', rankHeading: '{year} · {name}', rankAria: 'المرتبة {n}',
      rankEmptyTitle: 'لا توجد نتائج لسنة {year}', rankEmptyText: 'جرّب سنة أو تصنيفاً آخر.',
      searchTitle: 'البحث', searchSeoEmpty: 'اكتب اسم فيلم أو مسلسل في شريط البحث بالأعلى للعثور عليه.',
      searchEmptyTitle: 'ابحث في 35mm', searchEmptyText: 'أفلام ومسلسلات تلفزيونية كاملة في مكان واحد.',
      searchResultsTitle: 'نتائج البحث عن «{q}»', searchSeo: 'نتائج البحث في الأفلام والمسلسلات المتاحة للبث الفوري.',
      wlTitle: 'قائمتي', wlSeo: 'الأفلام والمسلسلات التي حفظتها لمشاهدتها لاحقاً — محفوظة في متصفحك.',
      wlEmptyTitle: 'قائمتك فارغة حتى الآن',
      wlEmptyText: 'اضغط على أيقونة الحفظ بجانب أي فيلم أو مسلسل لإضافته هنا ومشاهدته لاحقاً.',
      browseMovies: 'تصفح الأفلام', wlSavedTitle: 'محفوظاتي', itemCount: '{n} عنصر', itemCountOne: '{n} عنصر',
      // صفحة المحتوى
      titleDetails: '{title} | 35mm', moreInfo: 'مزيد من المعلومات', back: 'رجوع',
      continueWatching: 'متابعة المشاهدة', resumeFrom: 'المتابعة من {label}', watchedPct: 'شوهد {p}%',
      aboutTitle: 'القصة', detailsTitle: 'التفاصيل', episodesTitle: 'الحلقات', partsTitle: 'الأجزاء', typeLabel: 'النوع',
      seasonN: 'الموسم {n}', episodesCount: '{n} حلقة', episodesOne: '{n} حلقة', partsCount: '{n} جزء', partsOne: '{n} جزء', episodeNum: 'الحلقة {n}',
      filterEps: 'تصفية الحلقات…', totalEps: 'الحلقات', subtitlesLabel: 'الترجمة',
      subsAvailable: 'الإنجليزية (+ ترجمة عربية)', subsUnavailable: 'غير متوفرة', subsEnAr: 'الإنجليزية والعربية', subsInfo: 'الترجمة: {v}',
      director: 'المخرج', creator: 'المؤلف', releaseDate: 'تاريخ الإصدار', runtime: 'المدة',
      genres: 'التصنيفات', language: 'اللغة', quality: 'الجودة', colorLabel: 'الألوان', studio: 'الإنتاج',
      sourceLabel: 'المصدر', viewsLabel: 'الأصوات', ratingLabel: 'التقييم', totalTime: 'المدة الكلية',
      statusLabel: 'الحالة', countryLabel: 'الدولة', cast: 'طاقم التمثيل', seasonWord: 'الموسم', seasonsWord: 'المواسم',
      bwLabel: 'أبيض وأسود', colorLabel2: 'ملوّن', notAvailable: '—',
      titleNotFound: 'المحتوى غير موجود',
      titleNotFoundText: 'لم نعثر على هذا المحتوى؛ قد يكون محذوفاً أو أن الرابط غير صحيح.',
      relatedTitle: 'محتوى مشابه', fullMovie: 'الفيلم كاملاً', playNow: 'تشغيل',
      readMore: 'قراءة المزيد', readLess: 'عرض أقل',
      // أدوات المشغّل
      playAria: 'تشغيل', pauseAria: 'إيقاف مؤقت', prevEp: 'الحلقة السابقة', back10: 'رجوع 10 ثوانٍ',
      fwd10: 'تقدّم 10 ثوانٍ', muteAria: 'كتم الصوت', unmuteAria: 'إلغاء الكتم', volAria: 'مستوى الصوت',
      seekAria: 'شريط التقدّم', settingsAria: 'الإعدادات', speedTitle: 'سرعة التشغيل', speedNormal: 'عادي',
      pipAria: 'صورة داخل صورة', fsAria: 'ملء الشاشة', fsExitAria: 'إنهاء ملء الشاشة',
      nowPlaying: 'يُعرض الآن', upNext: 'التالي', epInProgress: 'قيد المشاهدة · {p}%',
      // الترجمة
      subsAria: 'الترجمة', subsOff: 'إيقاف', subsOrig: 'الإنجليزية (الأصلية)',
      subsAr: 'العربية (ترجمة تلقائية)', subsArOriginal: 'العربية (الأصلية)', subsAuto: 'تُترجم تلقائياً',
      subsNoneVideo: 'لا تتوفر ترجمة لهذا الفيديو', subsLoadFail: 'تعذّر تحميل الترجمة لهذا الفيديو',
      subsTranslating: 'جارٍ ترجمة النصوص… {p}%', subsTranslatingShort: 'جارٍ الترجمة…',
      subsTransFail: 'الترجمة غير متاحة حالياً — يتم عرض النص الأصلي بدلاً منها.',
      subsSync: 'تزامن', subsReset: 'إعادة ضبط التوقيت',
      switchedSource: 'تم التبديل إلى مصدر احتياطي ({s})',
    },
  };

  function t(key, vars) {
    let s = I18N[LANG] && I18N[LANG][key];
    if (s == null) s = I18N.en[key];
    if (s == null) s = key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
    return s;
  }

  const GENRE_LIST = [
    { id: 'all', key: 'gAll' },
    { id: 'action', key: 'gAction' },
    { id: 'adventure', key: 'gAdventure' },
    { id: 'scifi', key: 'gScifi' },
    { id: 'comedy', key: 'gComedy' },
    { id: 'drama', key: 'gDrama' },
    { id: 'animation', key: 'gAnimation' },
    { id: 'thriller', key: 'gThriller' },
    { id: 'crime', key: 'gCrime' },
    { id: 'mystery', key: 'gMystery' },
    { id: 'horror', key: 'gHorror' },
    { id: 'romance', key: 'gRomance' },
  ];
  const MOVIE_GENRES = GENRE_LIST;
  const SERIES_GENRES = GENRE_LIST;

  const SORTS = {
    trending: { key: 'sortTrending' },
    rating: { key: 'sortRating' },
    recent: { key: 'sortRecent' },
  };

  const ROUTE_TITLES = {
    home: 'titleHome', movies: 'titleMovies', series: 'titleSeries', rankings: 'titleRankings',
    watchlist: 'titleWatchlist', search: 'titleSearch', privacy: 'titlePrivacy', terms: 'titleTerms',
  };
  const RANK_YEAR_MIN = 1970;

  /* ======================= الأيقونات ======================= */
  const S = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const I = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 4.5v15l13-7.5z"/></svg>',
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg>',
    folder: `<svg ${S}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`,
    bookmark: `<svg ${S}><path d="M6 4h12v17l-6-4.4L6 21z"/></svg>`,
    arrowLeft: `<svg ${S} stroke-width="2.2"><path d="M19 12H5"/><path d="m11 6-6 6 6 6"/></svg>`,
    refresh: `<svg ${S} stroke-width="2.2"><path d="M20 11a8 8 0 1 0-2.3 6"/><path d="M20 4v7h-7"/></svg>`,
    alert: `<svg ${S}><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17.5v.01"/></svg>`,
    film: `<svg ${S}><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/></svg>`,
    search: `<svg ${S} stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
    chevron: `<svg ${S} stroke-width="2.4"><path d="m6 9 6 6 6-6"/></svg>`,
    check: `<svg ${S} stroke-width="2.4"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>`,
    bookmarkEmpty: `<svg ${S}><path d="M6 4h12v17l-6-4.4L6 21z"/></svg>`,
    info: `<svg ${S}><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.01"/></svg>`,
  };

  /* ======================= أدوات عامة ======================= */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toArr = (v) => (v == null ? [] : (Array.isArray(v) ? v : [v]));
  const first = (v) => { const a = toArr(v); return a.length ? String(a[0]) : ''; };
  const cleanText = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  // صور TMDB: يخزّن العنصر روابط كاملة جاهزة (poster/backdrop) حتى تعمل القوائم والمحفوظات دون استدعاءات إضافية
  const tmdbImg = (size, path) => (path ? `https://image.tmdb.org/t/p/${size}${path}` : '');
  const truncate = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s; };

  // مفتاح فريد لكل عمل (movie:27205 / tv:1396) لتجنّب تصادم المعرّفات بين الأفلام والمسلسلات
  function keyOf(o) {
    if (o && typeof o === 'object') return (o.type === 'series' ? 'tv' : 'movie') + ':' + o.id;
    return String(o || '');
  }
  function tmdbWebUrl(item) {
    const type = item && item.type === 'series' ? 'tv' : 'movie';
    return `${TMDB_WEB}/${type}/${encodeURIComponent(String(item && item.id != null ? item.id : ''))}`;
  }

  function fmtNum(n) { return Math.round(+n || 0).toLocaleString('en-US'); }

  function fmtViews(n) {
    n = +n || 0;
    if (n >= 1e6) { const x = n / 1e6; return (x >= 10 ? Math.round(x) : x.toFixed(1).replace(/\.0$/, '')) + (LANG === 'ar' ? ' مليون' : 'M'); }
    if (n >= 1e3) { const x = n / 1e3; return (x >= 100 ? Math.round(x) : x.toFixed(x >= 10 ? 0 : 1).replace(/\.0$/, '')) + (LANG === 'ar' ? ' ألف' : 'K'); }
    return String(n);
  }

  function resultCount(n) { return t(+n === 1 ? 'resultsOne' : 'resultsN', { n: fmtNum(n) }); }
  function itemCountText(n) { return t(+n === 1 ? 'itemCountOne' : 'itemCount', { n: fmtNum(n) }); }
  function viewsText(n) { return t(+n === 1 ? 'viewsOne' : 'views', { v: fmtViews(n) }); }

  function fmtDur(sec) {
    sec = Math.round(+sec || 0);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }

  function fmtRuntime(min) {
    min = Math.round(+min || 0);
    if (!min) return '';
    const h = Math.floor(min / 60), m = min % 60;
    const hs = LANG === 'ar' ? ' س' : 'h', ms = LANG === 'ar' ? ' د' : 'm';
    return h ? `${h}${hs}${m ? ' ' + m + ms : ''}` : `${m}${ms}`;
  }

  function debounce(fn, ms) { let t = 0; return function (...a) { clearTimeout(t); t = setTimeout(() => fn.apply(this, a), ms); }; }

  /* ======================= التخزين المحلي ======================= */
  function lsGet(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function lsSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* التخزين ممتلئ أو محظور */ }
  }

  let watchlist = [];
  let progressMap = {};

  function loadStores() {
    const wl = lsGet(LS_WL, []);
    watchlist = Array.isArray(wl) ? wl.filter((x) => x && x.id) : [];
    const pg = lsGet(LS_PG, {});
    progressMap = (pg && typeof pg === 'object' && !Array.isArray(pg)) ? pg : {};
  }

  function isSaved(item) { const k = keyOf(item); return watchlist.some((x) => keyOf(x) === k); }

  function refreshWlBadge() {
    const b = $('#wlCount');
    if (!b) return;
    const n = watchlist.length;
    b.textContent = n > 99 ? '99+' : String(n);
    b.hidden = n === 0;
  }

  function syncSaveButtons() {
    $$('.item[data-key]').forEach((el) => {
      const btn = $('.bm', el);
      if (!btn) return;
      const on = isSaved(el.dataset.key);
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.title = on ? t('saveRemove') : t('saveAdd');
      btn.setAttribute('aria-label', t('saveAria'));
    });
  }

  function toggleSave(item) {
    const key = keyOf(item);
    const idx = watchlist.findIndex((x) => keyOf(x) === key);
    let added;
    if (idx >= 0) {
      watchlist.splice(idx, 1);
      added = false;
    } else {
      watchlist.unshift({
        id: item.id, title: item.title, type: item.type || 'movie',
        year: item.year || '', creator: item.creator || '',
        rating: +item.rating || 0, downloads: +item.downloads || 0,
        poster: item.poster || '', backdrop: item.backdrop || '', card: item.card || '', ts: Date.now(),
      });
      added = true;
    }
    lsSet(LS_WL, watchlist);
    refreshWlBadge();
    syncSaveButtons();
    if (typeof heroSync === 'function') heroSync();
    toast(added ? t('toastAdded') : t('toastRemoved'));
    if (currentRoute === 'watchlist') renderWatchlist();
    return added;
  }

  function getProgress(item) { return progressMap[keyOf(item)] || null; }

  // تحديث صور وبيانات العناصر المحفوظة/قيد المشاهدة من TMDB عند فتح صفحة العمل
  function syncSavedArt(item) {
    if (!item) return;
    const k = keyOf(item);
    const apply = (rec) => {
      let dirty = false;
      const fields = ['title', 'year', 'creator', 'poster', 'backdrop', 'card'];
      for (const f of fields) {
        if (item[f] && rec[f] !== item[f]) { rec[f] = item[f]; dirty = true; }
      }
      if (+item.rating > 0 && +rec.rating !== +item.rating) { rec.rating = +item.rating; dirty = true; }
      if (+item.downloads > 0 && +rec.downloads !== +item.downloads) { rec.downloads = +item.downloads; dirty = true; }
      return dirty;
    };
    const w = watchlist.find((x) => keyOf(x) === k);
    if (w && apply(w)) lsSet(LS_WL, watchlist);
    const p = progressMap[k];
    if (p && apply(p)) lsSet(LS_PG, progressMap);
  }

  function setProgress(rec) {
    progressMap[rec.key || keyOf(rec)] = rec;
    const all = Object.values(progressMap).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    all.slice(40).forEach((r) => { delete progressMap[r.key || keyOf(r)]; });
    lsSet(LS_PG, progressMap);
  }

  function removeProgress(item) {
    const k = keyOf(item);
    if (progressMap[k]) { delete progressMap[k]; lsSet(LS_PG, progressMap); }
  }

  function continueList() {
    return Object.values(progressMap)
      .filter((r) => r && r.t > 3 && r.d > 0 && r.t / r.d < 0.97)
      .sort((a, b) => (b.updated || 0) - (a.updated || 0))
      .slice(0, 12);
  }

  function progressPct(r) { return Math.min(100, Math.max(2, (r.t / r.d) * 100)); }

  /* ======================= إشعارات ======================= */
  function toast(msg) {
    const box = $('#toasts');
    if (!box) return;
    const t = document.createElement('div');
    t.className = 'toast';
    t.innerHTML = I.check + '<span>' + esc(msg) + '</span>';
    box.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2300);
  }

  /* ======================= طبقة API ======================= */
  async function fetchJSON(url, ms = 15000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      let res;
      try { res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } }); }
      catch (e) { const err = new Error(e && e.name === 'AbortError' ? 'timeout' : 'network error'); err.type = 'network'; throw err; }
      let data = null;
      try { data = await res.json(); } catch (e) { /* non-json */ }
      if (!res.ok) {
        const info = (data && data.error) || {};
        const err = new Error(info.message || ('HTTP ' + res.status));
        err.status = res.status; err.type = info.type || 'http';
        throw err;
      }
      if (data === null) { const err = new Error(t('unexpectedResp')); err.type = 'bad_response'; throw err; }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function errTextFor(err) {
    if (err && err.type === 'config' && err.message) return err.message;
    return t('loadErrText');
  }

  const itemCache = new Map();     // key -> item (لإعادة استخدام بيانات البحث في صفحة المحتوى)

  // تحويل نتيجة TMDB (قائمة/بحث) إلى شكل العنصر الموحّد في الواجهة
  function normResult(r, fallbackType) {
    if (!r || r.id == null) return null;
    const mt = (r.media_type === 'tv' || r.media_type === 'movie') ? r.media_type
      : (fallbackType === 'series' ? 'tv' : fallbackType === 'movie' ? 'movie' : '');
    if (!mt) return null;
    const type = mt === 'tv' ? 'series' : 'movie';
    const date = r.release_date || r.first_air_date || '';
    const it = {
      id: String(r.id),
      type,
      title: cleanText(r.title || r.name || r.original_title || r.original_name || '') || String(r.id),
      year: date ? String(date).slice(0, 4) : '',
      creator: '',
      rating: +r.vote_average || 0,
      downloads: +r.vote_count || 0,
      desc: cleanText(r.overview),
      poster: tmdbImg('w500', r.poster_path),
      backdrop: tmdbImg('w1280', r.backdrop_path),
      // البطاقات عريضة (16:9) مثل 101movies: نستخدم صورة الخلفية أولاً ثم البوستر كاحتياط
      card: tmdbImg('w780', r.backdrop_path) || tmdbImg('w500', r.poster_path),
      lang: r.original_language || '',
    };
    itemCache.set(keyOf(it), it);
    return it;
  }

  async function apiSearch({ type, genre = 'all', sort = 'trending', q = '', year = '', page = 1 }) {
    const p = new URLSearchParams();
    const mt = type === 'series' ? 'tv' : 'movie';
    let path;
    if (q) {
      path = '/search';
      p.set('q', q);
      p.set('type', mt);
    } else if (genre === 'all' && (!sort || sort === 'trending') && !year) {
      path = `/trending/${mt}`;
    } else {
      path = `/discover/${mt}`;
      p.set('genre', genre);
      p.set('sort', sort);
      if (year) p.set('year', year);
    }
    p.set('page', String(page));
    const j = await fetchJSON(`${API}/tmdb${path}?${p.toString()}`);
    if (!j || typeof j !== 'object') { const err = new Error(t('unexpectedResp')); err.type = 'bad_response'; throw err; }
    const results = (Array.isArray(j.results) ? j.results : []).map((r) => normResult(r, type)).filter(Boolean);
    const totalPages = Math.min(Math.max(1, +(j.total_pages || j.totalPages || 1)), 500);
    const pageNow = +(j.page || page);
    return { items: results, page: pageNow, totalPages, totalResults: +(j.total_results || j.totalResults || results.length) };
  }

  function fetchDetail(type, id) {
    const t2 = type === 'series' ? 'tv' : 'movie';
    return fetchJSON(`${API}/tmdb/${t2}/${encodeURIComponent(String(id).replace(/[^0-9]/g, ''))}`, 20000);
  }

  // ذاكرة مؤقتة لبيانات وصور الحلقات من TMDB (/api/tmdb/tv/{id}/season/{n})
  const tmdbSeasonCache = new Map();     // "id:season" -> Promise<seasonObj|null>
  function fetchTmdbSeason(id, sn) {
    const tid = String(id || '').replace(/[^0-9]/g, '');
    const sNum = Math.max(1, +sn || 1);
    if (!tid) return Promise.resolve(null);
    const key = `${tid}:${sNum}`;
    if (tmdbSeasonCache.has(key)) return tmdbSeasonCache.get(key);
    const p = fetchJSON(`${API}/tmdb/tv/${encodeURIComponent(tid)}/season/${sNum}`, 15000).catch(() => {
      tmdbSeasonCache.delete(key);
      return null;
    });
    tmdbSeasonCache.set(key, p);
    return p;
  }

  function applyTmdbSeasonToEps(eps, seasonObj, sn) {
    if (!Array.isArray(eps) || !seasonObj || !Array.isArray(seasonObj.episodes)) return false;
    const byNum = new Map();
    for (const te of seasonObj.episodes) {
      if (te && +te.episode_number > 0) byNum.set(+te.episode_number, te);
    }
    let changed = false;
    for (const ep of eps) {
      const te = byNum.get(+ep.num);
      if (!te) continue;
      const tmdbName = cleanText(te.name);
      if (tmdbName && ep.name !== tmdbName) {
        ep.name = tmdbName;
        ep.title = tmdbName;
        ep.full = `${t('seasonN', { n: sn || ep.season || 1 })} · ${ep.short || ('E' + String(ep.num).padStart(2, '0'))} · ${tmdbName}`;
        changed = true;
      }
      const still = tmdbImg('w300', te.still_path);
      if (still && ep.still !== still) { ep.still = still; changed = true; }
      const ov = cleanText(te.overview);
      if (ov && ep.overview !== ov) { ep.overview = ov; changed = true; }
      if (te.air_date && ep.airDate !== te.air_date) { ep.airDate = te.air_date; changed = true; }
      if (+te.runtime > 0 && ep.dur !== (+te.runtime * 60)) { ep.dur = +te.runtime * 60; changed = true; }
      if (+te.vote_average > 0 && ep.rating !== +te.vote_average) { ep.rating = +te.vote_average; changed = true; }
    }
    return changed;
  }

  function itemFromDetail(d, type) {
    const date = d.release_date || d.first_air_date || '';
    const it = {
      id: String(d.id),
      type,
      title: cleanText(d.title || d.name || '') || String(d.id),
      year: d.year || (date ? String(date).slice(0, 4) : ''),
      creator: (d.director && d.director[0]) || (d.creators && d.creators[0]) || (d.cast && d.cast[0]) || '',
      rating: +d.vote_average || 0,
      downloads: +d.vote_count || 0,
      desc: cleanText(d.overview),
      poster: tmdbImg('w500', d.poster_path),
      backdrop: tmdbImg('w1280', d.backdrop_path),
      card: tmdbImg('w780', d.backdrop_path) || tmdbImg('w500', d.poster_path),
      lang: d.original_language || '',
      date,
    };
    itemCache.set(keyOf(it), it);
    return it;
  }

  function goTitle(item) {
    if (!item || item.id == null) return;
    const target = '#/title/' + encodeURIComponent(item.id) + '?type=' + (item.type === 'series' ? 'series' : 'movie');
    if (location.hash === target) router(); else location.hash = target;
  }

  /* ======================= مصادر VOD (MacCMS) ======================= */
  function resolveVod(type, id, season, episode, fresh, fast) {
    const p = new URLSearchParams();
    p.set('type', type === 'series' ? 'tv' : 'movie');
    p.set('id', String(id));
    if (type === 'series') { p.set('season', String(season || 1)); p.set('episode', String(episode || 1)); }
    if (fresh) p.set('fresh', '1');
    if (fast) p.set('fast', '1');
    return fetchJSON(`${API}/vod/resolve?${p.toString()}`, 34000);
  }

  function pickSource(vod) {
    const list = (vod && Array.isArray(vod.sources)) ? vod.sources : [];
    return list.find((s) => Array.isArray(s.episodes) && s.episodes.length) || null;
  }

  // بناء قائمة الحلقات/الأجزاء من رد /api/vod/resolve (مشترك بين صفحة المحتوى والمشغّل حتى تتطابق الفهارس والتقدّم)
  function sourceEpisodesFor(s, type, season) {
    let list = Array.isArray(s && s.episodes) ? s.episodes : [];
    if (type === 'series' && Array.isArray(s && s.seasons)) {
      const sn = +season || 1;
      const hit = s.seasons.find((se) => +se.seasonNumber === sn);
      if (hit && Array.isArray(hit.episodes) && hit.episodes.length) list = hit.episodes;
    }
    return list;
  }

  function buildEpsFromResolved(vod, type, season, tmdbId) {
    const allSrcs = (vod && Array.isArray(vod.sources))
      ? vod.sources.filter((s) => Array.isArray(s.episodes) && s.episodes.length)
      : [];
    const src = allSrcs[0] || null;
    const subs = Array.isArray(vod && vod.subtitles) ? vod.subtitles : [];
    if (!src) return { source: null, eps: [], quality: '', subtitles: subs };
    const enSub = subs.find((x) => x && x.lang === 'en') || null;
    const arSub = subs.find((x) => x && x.lang === 'ar') || null;
    const vodTid = String(tmdbId || (vod && vod.tmdbId) || '');
    const list = sourceEpisodesFor(src, type, season);
    const sn = +season || 1;
    const single = type !== 'series' && list.length === 1;
    const makeSubObj = (meta, lang, n) => {
      if (!meta) return null;
      if (!vodTid) return { lang, label: meta.label || (lang === 'ar' ? 'Arabic' : 'English'), url: meta.url };
      const lParam = lang === 'ar' ? '&lang=ar' : '';
      return {
        lang,
        label: meta.label || (lang === 'ar' ? 'Arabic' : 'English'),
        url: type === 'series'
          ? `${API}/vod/subtitle?type=tv&id=${encodeURIComponent(vodTid)}&season=${sn}&episode=${n}${lParam}&v=3`
          : `${API}/vod/subtitle?type=movie&id=${encodeURIComponent(vodTid)}${lParam}&v=3`,
      };
    };
    const eps = list.map((e, i) => {
      const n = i + 1;
      let ep;
      if (type === 'series') {
        const name = t('episodeN', { n });
        ep = {
          short: 'E' + String(n).padStart(2, '0'), name,
          full: t('seasonN', { n: sn }) + ' · ' + name,
          title: '', season: sn, ep: n, num: n,
          still: '', overview: '', airDate: '', rating: 0,
        };
      } else if (single) {
        ep = { short: '', name: t('fullMovie'), full: t('fullMovie'), title: '', season: null, ep: 1, num: 1 };
      } else {
        const nm = t('partN', { n });
        ep = {
          short: String(n), name: nm,
          full: nm,
          title: '', season: null, ep: n, num: n,
        };
      }
      ep.url = e.proxy || e.url;
      ep.rawUrl = e.url;
      ep.dur = 0;
      ep.sub = makeSubObj(enSub, 'en', n);
      ep.subAr = makeSubObj(arSub, 'ar', n);
      ep.source = src.sourceName || src.sourceId || '';
      ep.quality = src.quality || '';
      // مصادر احتياطية لنفس الحلقة/الفيلم عند فشل المصدر الأساسي أثناء التشغيل
      ep.alts = [];
      for (let si = 1; si < allSrcs.length; si++) {
        const altSrc = allSrcs[si];
        const altList = sourceEpisodesFor(altSrc, type, season);
        const ae = altList[i] || (type !== 'series' && altList.length === 1 ? altList[0] : null);
        if (ae && (ae.proxy || ae.url)) {
          ep.alts.push({
            url: ae.proxy || ae.url,
            rawUrl: ae.url,
            source: altSrc.sourceName || altSrc.sourceId || '',
            quality: altSrc.quality || '',
          });
        }
      }
      ep._altIdx = -1;
      return ep;
    });
    return { source: src, eps, quality: src.quality || '', subtitles: subs };
  }

  // ذاكرة مؤقتة لنتائج الحل لكل (نوع، معرّف، موسم)
  const seasonCache = new Map();     // key -> { ts, partial, data }
  const seasonInflight = new Map();  // key -> Promise
  const SEASON_TTL = 10 * 60 * 1000;
  const SEASON_PARTIAL_TTL = 30 * 1000;

  function resolveSeason(type, id, season, fresh, fast) {
    const sn = type === 'series' ? Math.max(1, +season || 1) : 0;
    const key = `${type}:${id}:${sn}`;
    const inflightKey = fast ? `${key}:fast` : `${key}:full`;
    if (!fresh) {
      const hit = seasonCache.get(key);
      if (hit) {
        const ttl = hit.partial ? SEASON_PARTIAL_TTL : SEASON_TTL;
        if (Date.now() - hit.ts < ttl && (!hit.partial || fast)) return Promise.resolve(hit.data);
      }
      const pending = seasonInflight.get(inflightKey);
      if (pending) return pending;
    }
    const p = resolveVod(type, id, sn, 1, fresh, fast).then((vod) => {
      const built = buildEpsFromResolved(vod, type, sn, id);
      const isPartial = !!(vod && (vod.partial || vod.subtitlesPending));
      const data = {
        vod, src: built.source, eps: built.eps, quality: built.quality,
        subtitles: built.subtitles, season: sn,
        partial: !!(vod && vod.partial),
        subtitlesPending: !!(vod && vod.subtitlesPending),
      };
      if (built.eps.length) {
        const prev = seasonCache.get(key);
        if (!isPartial || !prev || prev.partial || fresh) {
          seasonCache.set(key, { ts: Date.now(), partial: isPartial, data });
        }
      } else if (fresh) {
        seasonCache.delete(key);
      }
      return data;
    }).finally(() => {
      if (seasonInflight.get(inflightKey) === p) seasonInflight.delete(inflightKey);
    });
    seasonInflight.set(inflightKey, p);
    return p;
  }

  // دمج المصادر الاحتياطية والترجمات المكتملة في المشغّل المفتوح دون مقاطعة التشغيل
  function enrichOpenPlayer(item, sn, fullData) {
    if (!P.open || !P.item || !fullData || !Array.isArray(fullData.eps) || !fullData.eps.length) return;
    if (keyOf(P.item) !== keyOf(item)) return;
    if (item.type === 'series' && +P.season !== +sn) return;
    let subsAdded = false;
    P.eps.forEach((ep, i) => {
      const fe = fullData.eps[i];
      if (!fe) return;
      const seen = new Set([ep.rawUrl, ...(ep.alts || []).map((a) => a.rawUrl)].filter(Boolean));
      const candidates = [{ url: fe.url, rawUrl: fe.rawUrl, source: fe.source, quality: fe.quality }, ...(fe.alts || [])];
      if (!Array.isArray(ep.alts)) ep.alts = [];
      for (const c of candidates) {
        if (c && c.rawUrl && !seen.has(c.rawUrl)) { seen.add(c.rawUrl); ep.alts.push(c); }
      }
      if (!ep.sub && fe.sub) { ep.sub = fe.sub; subsAdded = true; }
      if (!ep.subAr && fe.subAr) { ep.subAr = fe.subAr; subsAdded = true; }
    });
    if (subsAdded) {
      const cur = P.eps[P.idx];
      if (cur && !P.sub.file && cur.sub) P.sub.file = cur.sub.url;
      if (cur && !P.sub.fileAr && cur.subAr) P.sub.fileAr = cur.subAr.url;
      updateCcInd();
      if (cur && P.sub.pref !== 'off' && !P.sub.loading && !P.sub.cues && !P.sub.cuesAr) activateSubs();
    }
  }

  /* ======================= عناصر الواجهة ======================= */
  const UI = {
    head: $('#head'), burger: $('#burger'), side: $('#side'), mask: $('#mask'),
    searchForm: $('#searchForm'), searchInput: $('#searchInput'), searchClear: $('#searchClear'),
    searchBack: $('#searchBack'), searchToggle: $('#searchToggle'), wlCount: $('#wlCount'), app: $('#app'),
    // المشغّل
    pMask: $('#playerMask'), pBox: $('#playerBox'), pMain: $('#pMain'), pVideo: $('#pVideo'),
    pVideoWrap: $('#pVideoWrap'), pTitle: $('#pTitle'), pTag: $('#pTag'), pNext: $('#pNext'), pPrev: $('#pPrev'),
    pClose: $('#pClose'), pInfo: $('#pInfo'), pLoading: $('#pLoading'), pBigPlay: $('#pBigPlay'), pFall: $('#pFall'),
    pFallTitle: $('#pFallTitle'), pFallText: $('#pFallText'), pRetry: $('#pRetry'), pFallLink: $('#pFallLink'),
    pNow: $('#pNow'), pLink: $('#pLink'), pEps: $('#pEps'),
    pSubs: $('#pSubs'), pSubsTxt: $('#pSubsTxt'), pFlash: $('#pFlash'), pTrans: $('#pTrans'), pTransTxt: $('#pTransTxt'),
    pCtrl: $('#pCtrl'), pSeek: $('#pSeek'), pBuf: $('#pBuf'), pPlayed: $('#pPlayed'), pThumb: $('#pThumb'), pTip: $('#pTip'),
    pToggle: $('#pToggle'), pBack10: $('#pBack10'), pFwd10: $('#pFwd10'),
    pMute: $('#pMute'), pVol: $('#pVol'), pCur: $('#pCur'), pDur: $('#pDur'),
    pCc: $('#pCc'), pSet: $('#pSet'), pPip: $('#pPip'), pFs: $('#pFs'),
    pMenuSub: $('#pMenuSub'), pMenuSet: $('#pMenuSet'),
    pSide: $('#pSide'), pSideTitle: $('#pSideTitle'), pSideMeta: $('#pSideMeta'), pSeasons: $('#pSeasons'),
  };

  /* ======================= حالة عامة ======================= */
  let currentRoute = 'home';
  let heroSync = null;                       // تحديث زر الحفظ في الـ Hero
  let refreshContinue = () => {};            // تحديث قسم "متابعة المشاهدة"
  const state = {
    movies: { genre: 'all', sort: 'trending' },
    series: { genre: 'all', sort: 'trending' },
    rankings: { type: 'movie', genre: 'all', year: String(new Date().getFullYear()) },
  };

  /* ======================= البطاقات ======================= */
  function cardEl(item, opts = {}) {
    const el = document.createElement('article');
    el.className = 'item';
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.dataset.id = item.id;
    el.dataset.type = item.type;
    el.dataset.key = keyOf(item);
    const rank = +opts.rank || 0;
    el.setAttribute('aria-label', (rank ? t('rankAria', { n: rank }) + ' — ' : '') + (item.type === 'series' ? t('typeSeries') : t('typeMovie')) + ' ' + item.title);
    el._item = item;

    const saved = isSaved(item);
    const prog = opts.progress || null;
    const badge = item.type === 'series'
      ? `<span class="is-hd is-series">${esc(t('seriesShort'))}</span>`
      : `<span class="is-hd">${esc(item.year || t('tagMovie'))}</span>`;
    const catText = item.creator || t(item.type === 'series' ? 'catSeries' : 'catMovie');
    const saveTitle = saved ? t('saveRemove') : t('saveAdd');
    const imgUrl = item.card || item.backdrop || item.poster || '';

    el.innerHTML =
      '<div class="img' + (imgUrl ? '' : ' noimg') + '">' +
        (imgUrl ? `<img src="${esc(imgUrl)}" alt="" loading="lazy" decoding="async" draggable="false">` : '') +
        `<div class="play-cue"><span>${I.play}</span></div>` +
        (rank ? `<span class="rank-num" aria-hidden="true">${rank}</span>` : '') +
        `<div class="item-quality">${badge}</div>` +
        '<div class="duration" hidden></div>' +
        (prog ? `<div class="progress"><i style="width:${progressPct(prog).toFixed(1)}%"></i></div>` : '') +
      '</div>' +
      `<div class="item-title-row">` +
        `<button class="bm${saved ? ' on' : ''}" type="button" aria-label="${esc(t('saveAria'))}" aria-pressed="${saved ? 'true' : 'false'}" title="${esc(saveTitle)}">${I.bookmark}</button>` +
        `<div class="title" dir="auto">${esc(item.title)}</div>` +
      `</div>` +
      '<div class="wrap">' +
        `<div class="cat">${I.folder}<span>${esc(catText)}</span></div>` +
        (item.downloads > 0 ? `<div class="views">${esc(viewsText(item.downloads))}</div>` : '') +
        (item.rating > 0 ? `<div class="rating">${I.star}<span dir="ltr">${(+item.rating).toFixed(1)}</span></div>` : '') +
      '</div>';

    const img = el.querySelector('img');
    if (img) {
      img.addEventListener('load', () => img.classList.add('in'), { once: true });
      img.addEventListener('error', () => {
        img.remove();
        const box = el.querySelector('.img');
        if (box) box.classList.add('noimg');
      }, { once: true });
    }

    if (prog) {
      const dEl = el.querySelector('.duration');
      let txt = '';
      if (item.type === 'series' && prog.epShort) txt = (prog.season ? 'S' + String(prog.season).padStart(2, '0') + ' ' : '') + String(prog.epShort).slice(0, 14);
      else if (prog.d) txt = fmtDur(prog.d);
      if (txt) { dEl.textContent = txt; dEl.hidden = false; }
    }
    return el;
  }

  function skeletonHTML(n = 12) {
    let h = '';
    for (let i = 0; i < n; i++) {
      h += '<div class="sk-item"><div class="sk"></div><div class="sk-line"></div><div class="sk-line short"></div></div>';
    }
    return h;
  }

  function stateHTML({ icon = I.film, title, text = '', action = '', compact = false }) {
    return '<div class="state' + (compact ? ' compact' : '') + '">' +
      `<div class="state-ico">${icon}</div>` +
      `<p>${esc(title)}</p>` +
      (text ? `<small>${esc(text)}</small>` : '') +
      (action || '') +
      '</div>';
  }

  // بطاقات TMDB لا تحتاج إثراءً إضافياً (لا استدعاءات تفاصيل لكل بطاقة)
  function observeCards() {}

  /* ======================= قائمة نتائج قابلة للتحميل التدريجي ======================= */
  class List {
    constructor({ el, type, genre = 'all', sort = 'trending', q = '', year = '', numbered = false, emptyTitle = '', emptyText = '' }) {
      this.el = el;
      this.type = type;           // 'movie' | 'series'
      this.genre = genre;
      this.sort = sort;
      this.q = q;
      this.year = year;
      this.numbered = !!numbered; // ترقيم البطاقات (صفحة الترتيب)
      this.emptyTitle = emptyTitle;
      this.emptyText = emptyText;
      this.page = 0;
      this.items = [];
      this.numFound = 0;
      this.totalPages = 1;
      this.loading = false;
      this.done = false;
      this.reqId = 0;
      this.grid = null;
      this.foot = null;
      this.onUpdate = null;
    }

    reset() {
      this.reqId++;
      this.page = 0;
      this.items = [];
      this.numFound = 0;
      this.totalPages = 1;
      this.loading = false;
      this.done = false;
      this.grid = null;
      this.foot = null;
      this.el.innerHTML = '';
    }

    async loadNext() {
      if (this.loading || this.done) return;
      const tk = ++this.reqId;
      const page = this.page + 1;
      this.loading = true;
      if (page === 1) {
        this.el.innerHTML = `<div class="grid" aria-busy="true">${skeletonHTML(12)}</div>`;
      } else {
        this.setFoot(true);
      }
      try {
        const res = await apiSearch({
          type: this.type, genre: this.genre, sort: this.sort, q: this.q, year: this.year, page,
        });
        if (tk !== this.reqId) return;
        this.loading = false;
        this.page = res.page || page;
        this.numFound = res.totalResults;
        this.totalPages = res.totalPages;
        const docs = res.items;
        const firstPage = page === 1;
        if (firstPage) this.el.innerHTML = '';
        this.items = firstPage ? docs : this.items.concat(docs);
        this.done = docs.length === 0 || this.page >= this.totalPages;

        if (firstPage && docs.length === 0) {
          this.el.innerHTML = stateHTML({
            icon: I.search,
            title: this.emptyTitle || t('emptyTitle'),
            text: this.emptyText || t('emptyText'),
          });
          this.grid = null;
          this.foot = null;
        } else {
          if (!this.grid) {
            this.grid = document.createElement('div');
            this.grid.className = 'grid';
            this.el.appendChild(this.grid);
            this.foot = document.createElement('div');
            this.foot.className = 'more';
            this.el.appendChild(this.foot);
          }
          const frag = document.createDocumentFragment();
          const base = this.items.length - docs.length;
          docs.forEach((d, i) => frag.appendChild(cardEl(d, this.numbered ? { rank: base + i + 1 } : undefined)));
          this.grid.appendChild(frag);
          this.setFoot(false);
        }
        if (this.onUpdate) this.onUpdate();
      } catch (err) {
        if (tk !== this.reqId) return;
        this.loading = false;
        if (page === 1) {
          this.el.innerHTML = stateHTML({
            icon: I.alert,
            title: t('loadErrTitle'),
            text: errTextFor(err),
            action: `<button class="btn btn-primary" type="button" data-retry>${I.refresh}<span>${esc(t('retry'))}</span></button>`,
          });
          const b = this.el.querySelector('[data-retry]');
          if (b) b.addEventListener('click', () => { this.reset(); this.loadNext(); });
          this.grid = null;
          this.foot = null;
        } else {
          this.setFoot(false, true);
        }
        if (this.onUpdate) this.onUpdate();
      }
    }

    setFoot(loadingMore, failed = false) {
      if (!this.foot) return;
      const shown = this.items.length;
      if (this.done) {
        this.foot.innerHTML = shown > 0 ? `<span class="page-info">${esc(t('endList', { n: fmtNum(this.numFound) }))}</span>` : '';
        return;
      }
      const moreBtn = loadingMore
        ? `<span class="spinner"></span><span>${esc(t('loadingMore'))}</span>`
        : `${I.refresh}<span>${esc(t('loadMore'))}</span>`;
      const retryBtn = failed ? ` — <button type="button" class="link-btn" data-more>${esc(t('retry'))}</button>` : '';
      this.foot.innerHTML =
        `<button type="button" data-more ${loadingMore ? 'disabled' : ''}>${moreBtn}</button>` +
        `<span class="page-info">${esc(t('shownOf', { a: fmtNum(shown), b: fmtNum(this.numFound) }))}${retryBtn}</span>`;
      if (!loadingMore) {
        this.foot.querySelectorAll('[data-more]').forEach((b) => {
          b.addEventListener('click', () => { if (!this.loading) this.loadNext(); });
        });
      }
    }
  }

  /* ======================= الترجمة: الملفات والمطابقة ======================= */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function fetchTimeout(url, ms = 14000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try { return await fetch(url, { signal: ctrl.signal }); }
    finally { clearTimeout(timer); }
  }

  /* ======================= الترجمة: كاش IndexedDB ======================= */
  const memCache = new Map();
  let idbP = null;

  function idbOpen() {
    if (idbP) return idbP;
    idbP = new Promise((resolve) => {
      try {
        if (!('indexedDB' in window)) { resolve(null); return; }
        const rq = indexedDB.open(IDB_NAME, 1);
        rq.onupgradeneeded = () => {
          const db = rq.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => resolve(null);
        rq.onblocked = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    return idbP;
  }

  const SUB_CACHE_TTL = 7 * 24 * 3600 * 1000;

  async function cacheDel(key) {
    memCache.delete(key);
    const db = await idbOpen();
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
    } catch (e) { /* تجاهل */ }
  }

  async function cacheGet(key) {
    if (memCache.has(key)) {
      const mv = memCache.get(key);
      if (mv && mv.ts && Date.now() - mv.ts > SUB_CACHE_TTL) { cacheDel(key); return null; }
      return mv;
    }
    const db = await idbOpen();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const rq = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
        rq.onsuccess = () => {
          const v = rq.result;
          if (v && v.ts && Date.now() - v.ts > SUB_CACHE_TTL) { cacheDel(key); resolve(null); return; }
          if (v !== undefined && v !== null) memCache.set(key, v);
          resolve(v === undefined ? null : v);
        };
        rq.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }

  async function cacheSet(key, val) {
    memCache.set(key, val);
    const db = await idbOpen();
    if (!db) return;
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.onerror = () => {};
      tx.onabort = () => {};
      tx.objectStore(IDB_STORE).put(val, key);
    } catch (e) { /* تجاهل */ }
  }

  /* ======================= الترجمة: جلب الملف عبر وسطاء CORS ======================= */
  function stripProxyHeader(txt) {
    const m = /(?:^|\n)[ \t]*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}[ \t]*-->)/.exec(txt);
    if (m) { const i = txt.indexOf(m[1]); return txt.slice(i); }
    const i = txt.indexOf('-->');
    if (i > 0) { const nl = txt.lastIndexOf('\n', i); if (nl >= 0) return txt.slice(nl + 1); }
    return txt;
  }

  // ملفات الترجمة تُقدَّم من الخادم المحلي (/api/vod/subtitle) فلا حاجة لوسطاء CORS
  async function fetchSubText(url) {
    const key = 'raw|' + url;
    const hit = await cacheGet(key);
    if (hit && typeof hit.text === 'string') return hit.text;
    if (!url) throw new Error('subs-fetch-failed');
    const r = await fetchTimeout(url, 18000);
    if (!r.ok) throw new Error('subs-fetch-failed');
    const txt = await r.text();
    if (!txt || txt.indexOf('-->') < 0) throw new Error('subs-fetch-failed');
    cacheSet(key, { text: txt, ts: Date.now() });
    return txt;
  }

  /* ======================= الترجمة: محلل SRT / VTT / SBV ======================= */
  function cueTime(x) {
    const parts = String(x).trim().replace(',', '.').split(':').map(Number);
    if (parts.some((n) => !isFinite(n))) return NaN;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0];
  }

  function parseCues(raw) {
    let s = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const firstTs = /(?:^|\n)[ \t]*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}[ \t]*-->)/.exec(s);
    if (firstTs) s = s.slice(s.indexOf(firstTs[1]));
    else s = stripProxyHeader(s);
    const T = '((?:\\d{1,2}:)?\\d{1,2}:\\d{2}[.,]\\d{1,3})';
    const tRe = new RegExp('^\\s*' + T + '\\s*(?:-->|,)\\s*' + T);
    const blocks = s.split(/\n{2,}/);
    const cues = [];
    for (const b of blocks) {
      const lines = b.split('\n').map((x) => x.trim()).filter(Boolean);
      if (!lines.length) continue;
      let ti = -1, m = null;
      for (let i = 0; i < Math.min(lines.length, 3); i++) {
        m = tRe.exec(lines[i]);
        if (m) { ti = i; break; }
      }
      if (ti < 0 || !m) continue;
      const st = cueTime(m[1]), en = cueTime(m[2]);
      const text = lines.slice(ti + 1).join('\n')
        .replace(/<[^>]+>/g, '')
        .replace(/\{\\[^}]+\}/g, '')
        .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
        .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
        .replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"')
        .replace(/[ \t]+/g, ' ').trim();
      if (!text || !isFinite(st) || !isFinite(en) || en <= st) continue;
      cues.push({ s: st, e: en, t: text });
    }
    cues.sort((a, b) => a.s - b.s || a.e - b.e);
    // دمج التكرار المتلاصق (شائع في نصوص ASR)
    const out = [];
    for (const c of cues) {
      const last = out[out.length - 1];
      if (last && last.t === c.t && c.s <= last.e + 0.2) { last.e = Math.max(last.e, c.e); continue; }
      out.push(c);
    }
    return out;
  }

  /* ======================= الترجمة: Google Translate (مجاني، CORS مفتوح) ======================= */
  function pickTranslated(j, n) {
    if (!Array.isArray(j) || !j.length) return null;
    if (j.length === n && j.every((x) => typeof x === 'string')) return j;
    if (j.length === n) {
      const out = j.map((x) => {
        if (typeof x === 'string') return x;
        if (Array.isArray(x)) {
          if (typeof x[0] === 'string') return x[0];
          if (Array.isArray(x[0])) return x[0].map((p) => (Array.isArray(p) ? (p[0] || '') : '')).join('');
        }
        return '';
      });
      if (out.every((x) => typeof x === 'string')) return out;
    }
    return null;
  }

  async function translateBatch(texts) {
    const p = new URLSearchParams();
    p.set('client', 'dict-chrome-ex');
    p.set('sl', 'en');
    p.set('tl', 'ar');
    texts.forEach((x) => p.append('q', x));
    const r = await fetchTimeout('https://clients5.google.com/translate_a/t?' + p.toString(), 18000);
    if (!r.ok) throw new Error('translate http ' + r.status);
    const out = pickTranslated(await r.json(), texts.length);
    if (!out) throw new Error('translate shape');
    return out;
  }

  async function translateOneGtx(text) {
    const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ar&dt=t&q=' + encodeURIComponent(text);
    const r = await fetchTimeout(url, 15000);
    if (!r.ok) throw new Error('gtx http ' + r.status);
    const j = await r.json();
    if (!Array.isArray(j) || !Array.isArray(j[0])) throw new Error('gtx shape');
    return j[0].map((x) => (x && x[0]) || '').join('');
  }

  const trSpark = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const trCleanAr = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  // تقسيم الحوار إلى دفعات (حد أحرف/عدد) لإرسالها دفعة واحدة إلى Google
  function batchCuesForTranslate(cues, have) {
    const out = [];
    let cur = [], chars = 0;
    cues.forEach((c, i) => {
      if (have && typeof have[i] === 'string' && have[i]) return;
      const txt = trSpark(c.t);
      if (!txt) return;
      if (cur.length && (chars + txt.length > 1000 || cur.length >= 36)) { out.push(cur); cur = []; chars = 0; }
      cur.push({ i, t: txt });
      chars += txt.length + 8;
    });
    if (cur.length) out.push(cur);
    return out;
  }

  /* ======================= المشغّل ======================= */
  const P = {
    open: false, item: null, eps: [], idx: 0, token: 0,
    pendingSeek: 0, lastTime: 0, saveAt: 0, hasSrc: false, wantPlay: false,
    // حالة المشغّل المخصص
    season: null, drag: null, previewFrac: null,
    idleTimer: 0, flashTimer: 0, flashTimer2: 0, lastMove: 0, raf: 0,
    subTok: 0, trTok: 0, noSubToast: {},
    sub: {
      file: null, fileAr: null, cues: null, cuesAr: null, nativeAr: false, loading: false, error: false, pref: 'ar',
      tr: null, trPct: 0, trState: 'idle', trKey: '', curIdx: -2, offset: 0,
    },
  };

  // تفضيلات المشغّل (سرعة/صوت/كتم) — محفوظة بين الجلسات
  const pp = { speed: 1, vol: 1, muted: false, lastVol: 1 };
  function loadPlayerPrefs() {
    try {
      const o = JSON.parse(localStorage.getItem(LS_PP) || 'null');
      if (o && typeof o === 'object') {
        const sp = +o.speed; pp.speed = (isFinite(sp) && sp >= 0.25 && sp <= 4) ? sp : 1;
        const vl = +o.vol; pp.vol = (isFinite(vl) && vl >= 0 && vl <= 1) ? vl : 1;
        pp.muted = !!o.muted;
        const lv = +o.lastVol; pp.lastVol = (isFinite(lv) && lv > 0 && lv <= 1) ? lv : (pp.vol > 0 ? pp.vol : 1);
      }
    } catch (e) { /* تجاهل */ }
    const sp = lsGet(LS_SUB_PREF, 'ar');
    P.sub.pref = (sp === 'off' || sp === 'en' || sp === 'ar') ? sp : 'ar';
  }
  function savePlayerPrefs() { try { localStorage.setItem(LS_PP, JSON.stringify(pp)); } catch (e) { /* تجاهل */ } }

  function setLoading(on) { UI.pLoading.hidden = !on; }
  function hideFallback() { UI.pFall.hidden = true; }

  function showFallback(title, text, canRetry) {
    UI.pFallTitle.textContent = title;
    UI.pFallText.textContent = text || '';
    UI.pRetry.hidden = !canRetry;
    UI.pFallLink.hidden = !P.item;
    if (P.item) UI.pFallLink.href = tmdbWebUrl(P.item);
    UI.pFall.hidden = false;
    UI.pBigPlay.hidden = true;
    setLoading(false);
  }

  // ── hls.js: تشغيل ملفات m3u8 عبر البروكسي الموقّع ──
  let hls = null;
  function destroyHls() {
    if (hls) { try { hls.destroy(); } catch (e) { /* تجاهل */ } hls = null; }
  }

  function tryFallbackSource(inst) {
    if (hls !== inst || !P.open) return false;
    const ep = P.eps[P.idx];
    if (!ep || !Array.isArray(ep.alts) || !ep.alts.length) return false;
    const nextIdx = (typeof ep._altIdx === 'number' ? ep._altIdx : -1) + 1;
    if (nextIdx >= ep.alts.length) return false;
    const alt = ep.alts[nextIdx];
    ep._altIdx = nextIdx;
    ep.url = alt.url;
    ep.rawUrl = alt.rawUrl;
    ep.source = alt.source;
    ep.quality = alt.quality;
    const resumeAt = P.lastTime > 3 ? P.lastTime : P.pendingSeek;
    P.pendingSeek = Math.max(0, +resumeAt || 0);
    P.wantPlay = true;
    toast(t('switchedSource', { s: alt.source + (alt.quality ? ' · ' + alt.quality : '') }));
    renderEps();
    setLoading(true);
    attachSource(ep.url);
    return true;
  }

  function disableNativeTracks(v) {
    try {
      const tracks = v && v.textTracks;
      if (!tracks) return;
      for (let i = 0; i < tracks.length; i++) tracks[i].mode = 'disabled';
    } catch (e) { /* تجاهل */ }
  }

  function attachSource(url) {
    const v = UI.pVideo;
    destroyHls();
    P.hasSrc = false;
    v.removeAttribute('src');
    disableNativeTracks(v);
    try { v.load(); } catch (e) { /* تجاهل */ }
    if (!url) { setLoading(false); showFallback(t('playErrTitle'), t('playErrText'), true); return; }
    P.hasSrc = true;
    const HlsLib = window.Hls;
    const isManifest = /\.m3u8(\?|$)/i.test(url) || /[?&]mode=manifest(&|$)/i.test(url);
    if (isManifest) {
      if (HlsLib && typeof HlsLib.isSupported === 'function' && HlsLib.isSupported()) {
        const inst = new HlsLib({ enableWorker: true, maxBufferLength: 30, backBufferLength: 60 });
        hls = inst;
        let mediaRec = 0, netRec = 0;
        inst.on(HlsLib.Events.MANIFEST_PARSED, () => {
          if (hls !== inst || !P.open) return;
          disableNativeTracks(v);
          applySpeed();
          if (P.wantPlay) tryPlay();
        });
        inst.on(HlsLib.Events.SUBTITLE_TRACKS_UPDATED, () => {
          if (hls !== inst || !P.open) return;
          try { inst.subtitleDisplay = false; inst.subtitleTrack = -1; } catch (e) { /* تجاهل */ }
          disableNativeTracks(v);
        });
        inst.on(HlsLib.Events.ERROR, (ev, data) => {
          if (hls !== inst || !P.open || !data || !data.fatal) return;
          if (data.type === HlsLib.ErrorTypes.MEDIA_ERROR && mediaRec < 2) {
            mediaRec++;
            try {
              if (mediaRec === 2 && typeof inst.swapAudioCodec === 'function') inst.swapAudioCodec();
              inst.recoverMediaError();
              return;
            } catch (e) { /* تجاهل */ }
          }
          if (data.type === HlsLib.ErrorTypes.NETWORK_ERROR && netRec < 1) {
            netRec++;
            try { inst.startLoad(); return; } catch (e) { /* تجاهل */ }
          }
          if (tryFallbackSource(inst)) return;
          destroyHls();
          P.wantPlay = false;
          setLoading(false);
          UI.pVideo.pause();
          showFallback(t('playErrTitle'), t('playErrText'), true);
          updatePlayUI();
          UI.pVideoWrap.classList.remove('idle');
        });
        inst.loadSource(url);
        inst.attachMedia(v);
        return;
      }
      if (v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl')) {
        v.src = url;
        v.load();
        if (P.wantPlay) tryPlay();
        return;
      }
      setLoading(false);
      showFallback(t('playErrTitle'), t('playErrText'), true);
      return;
    }
    // مصدر مباشر (mp4)
    v.src = url;
    v.load();
    if (P.wantPlay) tryPlay();
  }

  function resetPlayerUI() {
    hideFallback();
    UI.pBigPlay.hidden = true;
    setLoading(false);
    UI.pEps.innerHTML = '';
    UI.pSeasons.innerHTML = '';
    UI.pSeasons.hidden = true;
    UI.pNext.hidden = true;
    UI.pPrev.hidden = true;
    UI.pNow.textContent = t('loading');
    UI.pSide.hidden = true;
    UI.pBox.classList.remove('has-side');
    UI.pVideoWrap.classList.remove('idle');
    closeMenus();
    hideSubsOverlay();
    hideTransChip();
    hideFlash();
    resetSubState(null);
    destroyHls();
    UI.pPlayed.style.width = '0%';
    UI.pBuf.style.width = '0%';
    UI.pCur.textContent = '0:00';
    UI.pDur.textContent = '0:00';
    UI.pTip.hidden = true;
    UI.pFlash.textContent = '';
    UI.pToggle.classList.remove('is-playing');
    UI.pVideo.pause();
    UI.pVideo.removeAttribute('src');
    try { UI.pVideo.load(); } catch (e) { /* تجاهل */ }
  }

  function tryPlay() {
    const pr = UI.pVideo.play();
    if (pr && typeof pr.catch === 'function') {
      pr.catch((err) => {
        if (!P.open) return;
        if (err && err.name === 'NotAllowedError') {
          setLoading(false);
          UI.pBigPlay.hidden = false;
        }
      });
    }
  }

  async function openPlayer(item, opts = {}) {
    if (!item || item.id == null) return;
    if (P.open) closePlayer(true);
    const tk = ++P.token;
    P.open = true;
    P.item = item;
    P.eps = [];
    P.idx = 0;
    P.season = null;
    P.drag = null;
    P.previewFrac = null;
    P.pendingSeek = 0;
    P.lastTime = 0;
    P.hasSrc = false;
    P.wantPlay = false;
    P.noSubToast = {};

    document.body.classList.add('no-scroll');
    closeDrawer();
    closeMobileSearch();
    UI.pMask.hidden = false;
    UI.pTitle.textContent = item.title;
    UI.pTag.textContent = t(item.type === 'series' ? 'tagSeries' : 'tagMovie');
    UI.pTag.className = 'ptag' + (item.type === 'series' ? ' is-series' : '');
    if (UI.pLink) UI.pLink.href = tmdbWebUrl(item);
    resetPlayerUI();
    setLoading(true);
    startPlayerLoop();
    try { UI.pBox.focus({ preventScroll: true }); } catch (e) { /* تجاهل */ }

    const isSeries = item.type === 'series';
    const pr = getProgress(item);
    let season = null;
    if (isSeries) {
      const cand = opts.season != null ? opts.season
        : (opts.resume && opts.resume.season != null ? opts.resume.season : (pr && pr.season != null ? pr.season : 1));
      season = Math.max(1, +cand || 1);
    }
    let eps = Array.isArray(opts.eps) && opts.eps.length ? opts.eps : null;

    if (!eps) {
      // فتح مباشر (بطاقة "متابعة المشاهدة" مثلاً): نستخدم fast=1 لبدء التشغيل فوراً ثم نكمل باقي المصادر والترجمات في الخلفية
      try {
        const data = await resolveSeason(item.type, item.id, season || 1, false, true);
        if (tk !== P.token || !P.open) return;
        eps = data.eps;
        if (data.partial || data.subtitlesPending) {
          resolveSeason(item.type, item.id, season || 1, false, false)
            .then((full) => enrichOpenPlayer(item, season || 1, full))
            .catch(() => {});
        }
      } catch (e) {
        if (tk !== P.token || !P.open) return;
        showFallback(t('loadErrTitle'), errTextFor(e), false);
        return;
      }
      if (!eps || !eps.length) {
        showFallback(t('unavailableTitle'), t('unavailableText'), false);
        return;
      }
    }
    if (tk !== P.token || !P.open) return;
    P.season = season;
    P.eps = eps;

    // استئناف من حيث توقف المشاهد؟
    let startIdx = 0, startT = 0;
    if (opts.resume) {
      startIdx = Math.max(0, opts.resume.ep | 0);
      startT = +opts.resume.t || 0;
    } else if (pr && (pr.season == null || season == null || +pr.season === +season)) {
      startIdx = Math.max(0, pr.ep | 0);
      startT = +pr.t || 0;
    }
    if (startIdx >= P.eps.length) { startIdx = 0; startT = 0; }

    applyVolume();
    applySpeed();
    renderEps();
    playIdx(startIdx, startT, true);

    if (isSeries) {
      fetchTmdbSeason(item.id, season || 1).then((tmdbSe) => {
        if (tk !== P.token || !P.open || !tmdbSe) return;
        if (applyTmdbSeasonToEps(P.eps, tmdbSe, season || 1)) {
          renderEps();
          const curEp = P.eps[P.idx];
          if (curEp && UI.pNow) UI.pNow.textContent = curEp.full || P.item.title;
        }
      });
    }
  }

  function scrollActiveEp() {
    const act = UI.pEps.querySelector('.ps-ep.on');
    if (!act) return;
    const cr = UI.pEps.getBoundingClientRect();
    const ar = act.getBoundingClientRect();
    if (ar.height > 0 && cr.height > 0 && (ar.top < cr.top || ar.bottom > cr.bottom)) {
      UI.pEps.scrollTop += (ar.top - cr.top) - cr.height / 2 + ar.height / 2;
    }
  }

  function renderEps() {
    const multi = P.eps.length > 1;
    UI.pSide.hidden = !multi;
    UI.pBox.classList.toggle('has-side', multi);
    if (!multi) { UI.pEps.innerHTML = ''; UI.pSeasons.innerHTML = ''; UI.pSeasons.hidden = true; return; }
    const isSeries = !!(P.item && P.item.type === 'series');
    UI.pSideTitle.textContent = t(isSeries ? 'episodesTitle' : 'partsTitle');
    UI.pSideMeta.textContent = isSeries
      ? t('seasonN', { n: P.season || 1 }) + ' · ' + countEps(true, P.eps.length)
      : countEps(false, P.eps.length);
    UI.pSeasons.innerHTML = '';
    UI.pSeasons.hidden = true;

    // قائمة الحلقات/الأجزاء للموسم الحالي
    const pr = P.item ? getProgress(P.item) : null;
    const frag = document.createDocumentFragment();
    P.eps.forEach((e, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ps-ep' + (i === P.idx ? ' on' : '');
      b.dataset.ep = String(i);
      b.setAttribute('role', 'listitem');
      b.title = e.full || e.name || '';
      const len = +e.dur || 0;
      const inProg = !!(pr && (pr.ep | 0) === i && (pr.season == null || e.season == null || +pr.season === +e.season));
      const src = e.source ? `<span class="ps-src">${esc(e.source)}${e.quality ? ' · ' + esc(e.quality) : ''}</span>` : '';
      const thumb = e.still
        ? `<span class="ps-thumb"><img src="${esc(e.still)}" alt="" loading="lazy" decoding="async"><span class="ps-thumb-num">${esc(e.short || String(i + 1))}</span></span>`
        : `<span class="ps-num">${esc(e.short || String(i + 1))}</span>`;
      b.innerHTML =
        thumb +
        '<span class="ps-info">' +
          `<span class="ps-name" dir="auto">${esc(e.name || e.full || '')}</span>` +
          '<span class="ps-sub">' +
            (len ? `<span>${fmtDur(len)}</span>` : '') +
            (e.rating > 0 ? `<span class="ps-rate" dir="ltr">★ ${(+e.rating).toFixed(1)}</span>` : '') +
            src +
            (hasAnySub(e) ? `<span class="ps-cc" title="${esc(t('subsInfo', { v: e.subAr ? (e.sub ? t('subsEnAr') : t('subsArOriginal')) : t('subsAvailable') }))}">CC</span>` : '') +
            (inProg ? `<span class="ps-cur">${esc(t('epInProgress', { p: Math.round(progressPct(pr)) }))}</span>` : '') +
          '</span>' +
        '</span>' +
        `<span class="ps-play">${I.play}</span>`;
      frag.appendChild(b);
    });
    UI.pEps.innerHTML = '';
    UI.pEps.appendChild(frag);
    scrollActiveEp();
  }

  function playIdx(idx, startT = 0, autoplay = true) {
    const ep = P.eps[idx];
    if (!ep) return;
    P.idx = idx;
    P.pendingSeek = Math.max(0, +startT || 0);
    P.lastTime = 0;
    P.hasSrc = false;
    P.wantPlay = !!autoplay;
    P.drag = null;
    P.previewFrac = null;
    hideFallback();
    UI.pBigPlay.hidden = true;
    setLoading(true);
    closeMenus();
    UI.pVideo.pause();
    applySpeed();
    P.hasSrc = true;
    attachSource(ep.url || '');
    $$('.ps-ep', UI.pEps).forEach((b) => b.classList.toggle('on', +b.dataset.ep === idx));
    scrollActiveEp();
    UI.pNow.textContent = ep.full || P.item.title;
    UI.pNext.hidden = !(P.eps.length > 1 && idx < P.eps.length - 1);
    UI.pPrev.hidden = !(P.eps.length > 1 && idx > 0);
    startEpisodeSubs(ep);
    updateTimelineUI();
  }

  function saveProgressNow() {
    if (!P.open || !P.item || !P.hasSrc) return;
    const v = UI.pVideo;
    const d = v.duration, t = v.currentTime;
    if (!isFinite(d) || d < 5 || !isFinite(t) || t < 3) return;
    if (t / d > 0.985 || d - t < 6) { removeProgress(P.item); return; }
    const ep = P.eps[P.idx] || {};
    const it = P.item;
    setProgress({
      key: keyOf(it), id: it.id, title: it.title, type: it.type,
      year: it.year || '', creator: it.creator || '',
      rating: +it.rating || 0, downloads: +it.downloads || 0,
      poster: it.poster || '', backdrop: it.backdrop || '', card: it.card || '',
      season: ep.season != null ? ep.season : null,
      ep: P.idx, t, d,
      epShort: ep.short || '', label: ep.full || '',
      updated: Date.now(),
    });
  }

  function closePlayer(silent = false) {
    if (!P.open) return;
    if (!silent) saveProgressNow();
    P.open = false;
    P.hasSrc = false;
    P.wantPlay = false;
    P.token++;
    P.subTok++;
    P.trTok++;
    P.item = null;
    P.eps = [];
    P.idx = 0;
    P.season = null;
    P.drag = null;
    P.previewFrac = null;
    clearTimeout(P.idleTimer); P.idleTimer = 0;
    clearTimeout(P.flashTimer); clearTimeout(P.flashTimer2); P.flashTimer = 0; P.flashTimer2 = 0;
    if (P.raf) { try { cancelAnimationFrame(P.raf); } catch (e) { /* تجاهل */ } P.raf = 0; }
    if (isFs()) { try { (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document); } catch (e) { /* تجاهل */ } }
    UI.pVideoWrap.classList.remove('idle');
    closeMenus();
    hideSubsOverlay();
    hideTransChip();
    UI.pFlash.classList.remove('show');
    UI.pFlash.hidden = true;
    Object.assign(P.sub, { file: null, fileAr: null, cues: null, cuesAr: null, nativeAr: false, tr: null, loading: false, error: false, trPct: 0, trState: 'idle', trKey: '', curIdx: -2, offset: 0 });
    UI.pMask.hidden = true;
    if (!UI.side.classList.contains('open')) document.body.classList.remove('no-scroll');
    destroyHls();
    UI.pVideo.pause();
    UI.pVideo.removeAttribute('src');
    try { UI.pVideo.load(); } catch (e) { /* تجاهل */ }
    UI.pEps.innerHTML = '';
    UI.pSeasons.innerHTML = '';
    UI.pNext.hidden = true;
    UI.pPrev.hidden = true;
    UI.pSide.hidden = true;
    UI.pBox.classList.remove('has-side');
    hideFallback();
    UI.pBigPlay.hidden = true;
    setLoading(false);
    if (!silent) {
      if (currentRoute === 'home' && typeof refreshContinue === 'function') refreshContinue();
      if (currentRoute === 'title' && typeof titleRefresh === 'function') titleRefresh();
    }
  }

  /* ======================= المشغّل: الترجمة ======================= */
  function hideSubsOverlay() { UI.pSubs.hidden = true; UI.pSubsTxt.textContent = ''; }

  function hasAnySub(ep) { return !!(ep && (ep.sub || ep.subAr)); }

  function updateCcInd() {
    const s = P.sub;
    const ep = P.eps[P.idx];
    const has = hasAnySub(ep);
    UI.pCc.classList.toggle('none', !has);
    UI.pCc.classList.toggle('on', has && s.pref !== 'off');
    UI.pCc.classList.toggle('busy', has && (s.loading || s.trState === 'running'));
  }

  function showTransChip(txt) {
    UI.pTransTxt.textContent = txt || '';
    UI.pTrans.hidden = false;
  }
  function hideTransChip() { UI.pTrans.hidden = true; UI.pTransTxt.textContent = ''; }

  function updateTransChip() {
    const s = P.sub;
    if (!P.open || s.pref !== 'ar' || s.nativeAr) { hideTransChip(); return; }
    if (s.trState === 'running') showTransChip(t('subsTranslatingShort') + ' ' + Math.round(s.trPct) + '%');
    else if (s.loading && !s.cues && !s.cuesAr) showTransChip(t('subsTranslatingShort'));
    else hideTransChip();
  }

  function resetSubState(ep) {
    P.subTok++;
    P.trTok++;
    const s = P.sub;
    s.file = (ep && ep.sub) ? ep.sub.url : null;
    s.fileAr = (ep && ep.subAr) ? ep.subAr.url : null;
    s.cues = null;
    s.cuesAr = null;
    s.nativeAr = false;
    s.loading = false;
    s.error = false;
    s.trPct = 0;
    s.trState = 'idle';
    s.trKey = '';
    s.curIdx = -2;
    s.offset = 0;
    hideSubsOverlay();
    hideTransChip();
    updateCcInd();
  }

  function startEpisodeSubs(ep) {
    resetSubState(ep);
    if (!hasAnySub(ep)) {
      // تنبيه مرة واحدة لكل حلقة عند تفعيل الترجمة على فيديو بلا ملف ترجمة
      if (P.sub.pref !== 'off' && P.eps.length > 1) {
        const key = (P.item ? P.item.id : '') + '|' + P.idx;
        if (!P.noSubToast[key]) { P.noSubToast[key] = 1; toast(t('subsNoneVideo')); }
      }
      return;
    }
    if (P.sub.pref !== 'off') activateSubs();
  }

  async function activateSubs() {
    const s = P.sub, ep = P.eps[P.idx];
    if (!P.open || !hasAnySub(ep)) { updateCcInd(); return; }
    // عند اختيار العربية وتوفّر ترجمة عربية أصلية من الخادم نحمّلها مباشرة دون انتظار الترجمة الآلية
    if (P.sub.pref === 'ar' && ep.subAr) {
      if (s.cuesAr) {
        s.nativeAr = true;
        s.trState = 'done';
        s.trPct = 100;
        hideTransChip();
        updateCcInd();
        updateSubtitleDisplay(true);
        return;
      }
      if (s.loading) return;
      const tk = ++P.subTok;
      s.loading = true; s.error = false; s.curIdx = -2;
      updateCcInd();
      try {
        const rawAr = await fetchSubText(ep.subAr.url);
        if (tk !== P.subTok || !P.open) return;
        const parsedAr = parseCues(rawAr);
        if (parsedAr.length) {
          s.loading = false;
          s.cuesAr = parsedAr;
          s.nativeAr = true;
          s.trState = 'done';
          s.trPct = 100;
          s.curIdx = -2;
          hideTransChip();
          updateCcInd();
          updateSubtitleDisplay(true);
          return;
        }
      } catch (e) {
        if (tk !== P.subTok || !P.open) return;
      }
      s.loading = false;
      // إذا تعذّرت الترجمة العربية الأصلية نسقط بسلاسة إلى الإنجليزية + ترجمة Google إن توفّرت
      if (!ep.sub) {
        s.error = true; updateCcInd(); updateTransChip();
        toast(t('subsLoadFail'));
        return;
      }
    }
    if (!ep.sub) {
      if (s.pref === 'en' && ep.subAr) {
        s.error = true; updateCcInd();
        toast(t('subsNoneVideo'));
      }
      return;
    }
    if (s.file !== ep.sub.url) return;
    if (s.cues) {
      if (s.pref === 'ar') ensureArabic();
      updateCcInd();
      updateSubtitleDisplay(true);
      return;
    }
    if (s.loading) return;
    const tk = ++P.subTok;
    s.loading = true; s.error = false; s.curIdx = -2;
    updateCcInd(); updateTransChip();
    let raw;
    try {
      raw = await fetchSubText(ep.sub.url);
    } catch (e) {
      if (tk !== P.subTok || !P.open) return;
      s.loading = false; s.error = true; updateCcInd(); updateTransChip();
      toast(t('subsLoadFail'));
      return;
    }
    if (tk !== P.subTok || !P.open) return;
    let cues = [];
    try { cues = parseCues(raw); } catch (e) { cues = []; }
    s.loading = false;
    if (!cues.length) {
      s.error = true; s.cues = null; updateCcInd(); updateTransChip();
      toast(t('subsLoadFail'));
      return;
    }
    s.cues = cues; s.curIdx = -2;
    updateCcInd(); updateTransChip();
    if (s.pref === 'ar') ensureArabic();
    updateSubtitleDisplay(true);
  }

  async function ensureArabic() {
    const s = P.sub, ep = P.eps[P.idx];
    if (!P.open || s.pref !== 'ar' || !ep || !ep.sub || !s.cues || !s.cues.length) return;
    const cues = s.cues;
    const key = 'tr|' + ep.sub.url + '|ar|v1';
    if (s.tr && s.tr.length === cues.length && s.tr.every((x) => typeof x === 'string' && x)) {
      s.trState = 'done'; s.trPct = 100; hideTransChip(); updateCcInd(); return;
    }
    if (s.trState === 'running' && s.trKey === key) return;
    const job = ++P.trTok;
    s.trKey = key; s.trState = 'running'; s.trPct = 0; s.curIdx = -2;
    updateCcInd(); updateTransChip();

    const tr = (s.tr && s.tr.length === cues.length) ? s.tr : new Array(cues.length).fill(null);
    s.tr = tr;
    try {
      const cached = await cacheGet(key);
      if (job !== P.trTok) return;
      if (cached && Array.isArray(cached.tr) && cached.tr.length === cues.length) {
        cached.tr.forEach((v, i) => { if (typeof v === 'string' && v) tr[i] = v; });
      }
    } catch (e) { /* تجاهل */ }
    if (job !== P.trTok) return;

    // نصوص فارغة/رمزية لا تحتاج ترجمة
    let have = 0;
    cues.forEach((c, i) => {
      if (typeof tr[i] === 'string' && tr[i]) { have++; return; }
      if (!trSpark(c.t)) { tr[i] = c.t; have++; }
    });
    const total = cues.length;
    const remaining = total - have;
    if (remaining <= 0) { finishArabic(job, key, tr, 0, 0); return; }
    s.trPct = Math.round((have / total) * 100);
    updateTransChip(); updateCcInd();
    updateSubtitleDisplay(true);

    const batches = batchCuesForTranslate(cues, tr);
    let done = have, failed = 0;
    for (const b of batches) {
      if (job !== P.trTok) return;
      // المحاولة الأساسية: clients5 (عدة أسطر في طلب واحد) مع إعادة محاولة واحدة
      let res = null;
      for (let a = 0; a < 2 && !res; a++) {
        try { if (a) await sleep(600); res = await translateBatch(b.map((x) => x.t)); }
        catch (e) { res = null; }
      }
      if (job !== P.trTok) return;
      if (res) {
        b.forEach((x, k) => {
          const v = trCleanAr(res[k]);
          if (v) { tr[x.i] = v; done++; } else { failed++; }
        });
      } else {
        // البديل: translate.googleapis.com لكل سطر
        let gfail = 0;
        for (const x of b) {
          if (job !== P.trTok) return;
          let ok = false;
          for (let a = 0; a < 2 && !ok; a++) {
            try {
              if (a) await sleep(450);
              const v = trCleanAr(await translateOneGtx(x.t));
              if (v) { tr[x.i] = v; ok = true; }
            } catch (e) { ok = false; }
          }
          if (ok) done++; else { failed++; gfail++; }
        }
        if (gfail === b.length) break; // الخدمة غير متاحة الآن — توقف مبكراً
      }
      s.trPct = Math.round((done / total) * 100);
      s.curIdx = -2;
      updateTransChip();
      updateSubtitleDisplay(true);
    }
    if (job !== P.trTok) return;
    finishArabic(job, key, tr, failed, remaining);
  }

  function finishArabic(job, key, tr, failed, remaining) {
    if (job !== P.trTok) return;
    const s = P.sub;
    const hasAny = tr.some((x) => typeof x === 'string' && x);
    s.curIdx = -2;
    if (!hasAny || (remaining > 0 && failed >= remaining)) {
      s.trState = 'fail'; s.trPct = 0; hideTransChip(); updateCcInd();
      toast(t('subsTransFail'));
      updateSubtitleDisplay(true);
      return;
    }
    cacheSet(key, { tr: tr.slice(), ts: Date.now() });
    s.trState = failed > 0 ? 'partial' : 'done';
    s.trPct = 100;
    hideTransChip(); updateCcInd();
    if (failed > 0) toast(t('subsTransFail'));
    updateSubtitleDisplay(true);
  }

  function setSubPref(mode) {
    if (mode !== 'off' && mode !== 'en' && mode !== 'ar') mode = 'off';
    const s = P.sub;
    s.pref = mode;
    try { localStorage.setItem(LS_SUB_PREF, JSON.stringify(mode)); } catch (e) { /* تجاهل */ }
    closeMenus();
    s.curIdx = -2;
    const ep = P.eps[P.idx];
    const has = hasAnySub(ep);
    if (mode === 'off') {
      hideSubsOverlay(); hideTransChip(); updateCcInd();
      flash(t('subsOff'));
      return;
    }
    flash(mode === 'ar' ? (ep && ep.subAr ? t('subsArOriginal') : t('subsAr')) : t('subsOrig'));
    if (mode !== 'ar') hideTransChip();
    if (!has) { toast(t('subsNoneVideo')); updateCcInd(); return; }
    activateSubs();
    updateSubtitleDisplay(true);
  }

  function cycleSubs() {
    const ep = P.eps[P.idx];
    if (!hasAnySub(ep)) { flash(t('subsNoneVideo')); return; }
    const order = ['off', 'en', 'ar'];
    setSubPref(order[(order.indexOf(P.sub.pref) + 1) % order.length]);
  }

  function findCue(cues, tnow) {
    let lo = 0, hi = cues.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const c = cues[mid];
      if (tnow < c.s) hi = mid - 1;
      else if (tnow >= c.e) lo = mid + 1;
      else return mid;
    }
    return -1;
  }

  function updateSubtitleDisplay(force) {
    const s = P.sub, el = UI.pSubs;
    const useNativeAr = s.pref === 'ar' && s.nativeAr && s.cuesAr && s.cuesAr.length > 0;
    const activeCues = useNativeAr ? s.cuesAr : s.cues;
    if (!P.open || s.pref === 'off' || !activeCues || !activeCues.length) {
      if (!el.hidden) el.hidden = true;
      return;
    }
    const now = (UI.pVideo.currentTime || 0) - (s.offset || 0);
    if (!force && s.curIdx >= 0 && s.curIdx < activeCues.length) {
      const c = activeCues[s.curIdx];
      if (now >= c.s && now < c.e) return; // نفس المقطع
    }
    const idx = findCue(activeCues, now);
    if (!force && idx === s.curIdx) return;
    s.curIdx = idx;
    if (idx < 0) { el.hidden = true; return; }
    const c = activeCues[idx];
    let txt = c.t, ar = useNativeAr;
    if (!useNativeAr && s.pref === 'ar' && s.tr && typeof s.tr[idx] === 'string' && s.tr[idx]) { txt = s.tr[idx]; ar = true; }
    el.hidden = false;
    el.classList.toggle('ar', ar);
    el.dir = ar ? 'rtl' : 'ltr';
    el.lang = ar ? 'ar' : 'en';
    if (UI.pSubsTxt.textContent !== txt) UI.pSubsTxt.textContent = txt;
  }

  /* ======================= المشغّل: أدوات التحكم ======================= */
  function isFs() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }

  function hideFlash() {
    clearTimeout(P.flashTimer); clearTimeout(P.flashTimer2);
    P.flashTimer = 0; P.flashTimer2 = 0;
    UI.pFlash.classList.remove('show');
    UI.pFlash.hidden = true;
  }

  function flash(txt) {
    if (!P.open || !txt) return;
    clearTimeout(P.flashTimer); clearTimeout(P.flashTimer2);
    UI.pFlash.textContent = txt;
    UI.pFlash.hidden = false;
    UI.pFlash.classList.add('show');
    const ms = Math.min(2600, Math.max(900, 500 + String(txt).length * 38));
    P.flashTimer = setTimeout(() => {
      UI.pFlash.classList.remove('show');
      P.flashTimer2 = setTimeout(() => { if (!UI.pFlash.classList.contains('show')) UI.pFlash.hidden = true; }, 260);
    }, ms);
  }

  function applySpeed() {
    const v = UI.pVideo;
    try { v.defaultPlaybackRate = pp.speed; v.playbackRate = pp.speed; } catch (e) { /* تجاهل */ }
  }

  function updateMuteUI() {
    const muted = pp.muted || pp.vol <= 0.001;
    UI.pMute.classList.toggle('is-muted', muted);
    const lbl = t(muted ? 'unmuteAria' : 'muteAria');
    UI.pMute.setAttribute('aria-label', lbl);
    UI.pMute.title = lbl;
    UI.pVol.value = String(pp.vol);
    const rtl = document.documentElement.dir === 'rtl';
    const pct = Math.round((muted ? 0 : pp.vol) * 100);
    UI.pVol.style.background = `linear-gradient(to ${rtl ? 'left' : 'right'},var(--accent) ${pct}%,rgba(255,255,255,.28) ${pct}%)`;
  }

  function applyVolume() {
    const v = UI.pVideo;
    v.volume = Math.min(1, Math.max(0, pp.vol));
    v.muted = !!pp.muted || pp.vol <= 0.001;
    updateMuteUI();
  }

  function toggleMute() {
    if (pp.vol <= 0.001) { pp.vol = pp.lastVol || 1; pp.muted = false; }
    else pp.muted = !pp.muted;
    savePlayerPrefs();
    applyVolume();
    flash(t(UI.pVideo.muted ? 'muteAria' : 'unmuteAria'));
  }

  function nudgeVolume(d) {
    pp.vol = Math.min(1, Math.max(0, Math.round((pp.vol + d) * 100) / 100));
    if (pp.vol > 0) { pp.lastVol = pp.vol; pp.muted = false; } else pp.muted = true;
    savePlayerPrefs();
    applyVolume();
    flash(Math.round(pp.vol * 100) + '%');
  }

  function setSpeed(r) {
    r = Math.min(4, Math.max(0.25, +r || 1));
    pp.speed = r;
    savePlayerPrefs();
    applySpeed();
    buildSetMenu();
    flash(r === 1 ? '1×' : r + '×');
  }

  function updatePlayUI() {
    const v = UI.pVideo;
    const playing = !v.paused && !v.ended;
    UI.pToggle.classList.toggle('is-playing', playing);
    const lbl = t(playing ? 'pauseAria' : 'playAria');
    if (UI.pToggle.getAttribute('aria-label') !== lbl) {
      UI.pToggle.setAttribute('aria-label', lbl);
      UI.pToggle.title = lbl;
    }
  }

  function updateTimelineUI() {
    const v = UI.pVideo;
    const d = v.duration;
    const dur = (isFinite(d) && d > 0) ? d : 0;
    const cur = (isFinite(v.currentTime) && v.currentTime > 0) ? v.currentTime : 0;
    if (!P.drag) {
      const frac = dur ? Math.min(1, Math.max(0, cur / dur)) : 0;
      const w = (frac * 100).toFixed(3) + '%';
      if (UI.pPlayed.style.width !== w) UI.pPlayed.style.width = w;
    }
    const curShown = (P.drag && P.previewFrac != null) ? P.previewFrac * dur : cur;
    const curTxt = fmtDur(curShown), durTxt = fmtDur(dur);
    if (UI.pCur.textContent !== curTxt) UI.pCur.textContent = curTxt;
    if (UI.pDur.textContent !== durTxt) UI.pDur.textContent = durTxt;
    const maxS = String(Math.round(dur)), nowS = String(Math.round(curShown));
    if (UI.pSeek.getAttribute('aria-valuemax') !== maxS) UI.pSeek.setAttribute('aria-valuemax', maxS);
    if (UI.pSeek.getAttribute('aria-valuenow') !== nowS) UI.pSeek.setAttribute('aria-valuenow', nowS);
    try {
      const b = v.buffered;
      let end = 0;
      if (b && b.length && dur) {
        for (let i = 0; i < b.length; i++) {
          if (b.start(i) <= cur + 1 && b.end(i) > end) end = b.end(i);
        }
        if (!end) end = b.end(b.length - 1);
      }
      const bw = dur ? (Math.min(1, end / dur) * 100).toFixed(2) + '%' : '0%';
      if (UI.pBuf.style.width !== bw) UI.pBuf.style.width = bw;
    } catch (e) { /* تجاهل */ }
  }

  function seekBy(delta, opts) {
    const v = UI.pVideo;
    if (!P.open || !P.hasSrc || !isFinite(v.duration) || v.duration <= 0) return;
    const rawTarget = (opts && opts.abs != null) ? opts.abs : (v.currentTime + delta);
    const target = Math.min(Math.max(0, rawTarget), Math.max(0, v.duration - 0.05));
    try { v.currentTime = target; } catch (e) { return; }
    P.sub.curIdx = -2;
    updateTimelineUI();
    updateSubtitleDisplay(true);
    flash((opts && opts.abs != null) ? fmtDur(target) : ((delta >= 0 ? '+' : '−') + Math.abs(delta) + 's'));
  }

  function togglePlay() {
    const v = UI.pVideo;
    if (!P.open || !P.hasSrc || !P.eps[P.idx] || !UI.pFall.hidden) return;
    if (v.paused || v.ended) {
      if (!UI.pBigPlay.hidden) { UI.pBigPlay.hidden = true; setLoading(true); }
      P.wantPlay = true;
      tryPlay();
    } else {
      P.wantPlay = false;
      v.pause();
    }
  }

  function updateFsUI() {
    const on = isFs();
    UI.pFs.classList.toggle('is-fs', on);
    const lbl = t(on ? 'fsExitAria' : 'fsAria');
    UI.pFs.setAttribute('aria-label', lbl);
    UI.pFs.title = lbl;
    UI.pFs.setAttribute('data-i18n-title', on ? 'fsExitAria' : 'fsAria');
    UI.pFs.setAttribute('data-i18n-aria', on ? 'fsExitAria' : 'fsAria');
  }

  function toggleFullscreen() {
    const el = UI.pVideoWrap;
    try {
      if (isFs()) { (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document); return; }
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!req) return;
      const p = req.call(el);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) { /* تجاهل */ }
  }

  function togglePip() {
    const v = UI.pVideo;
    try {
      if (document.pictureInPictureElement) { document.exitPictureInPicture().catch(() => {}); return; }
      if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function') {
        const p = v.requestPictureInPicture();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (e) { /* تجاهل */ }
  }

  function closeMenus() {
    UI.pMenuSub.hidden = true;
    UI.pMenuSet.hidden = true;
    UI.pCc.setAttribute('aria-expanded', 'false');
    UI.pSet.setAttribute('aria-expanded', 'false');
  }

  function menuRow(mode, label, sub, on) {
    return `<button type="button" class="pv-mi${on ? ' on' : ''}" data-sub="${mode}" role="menuitemradio" aria-checked="${on ? 'true' : 'false'}">` +
      `<span class="pv-mi-t">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>${on ? I.check : ''}</button>`;
  }

  function buildSubMenu() {
    const s = P.sub, ep = P.eps[P.idx];
    const has = hasAnySub(ep);
    let h = `<div class="pv-menu-hd">${esc(t('subsAria'))}</div>`;
    if (!has) {
      h += `<div class="pv-mi dis"><span class="pv-mi-t">${esc(t('subsNoneVideo'))}</span></div>`;
    } else {
      h += menuRow('off', t('subsOff'), '', s.pref === 'off');
      if (ep.sub) h += menuRow('en', t('subsOrig'), '', s.pref === 'en');
      if (ep.subAr) h += menuRow('ar', t('subsArOriginal'), '', s.pref === 'ar');
      else h += menuRow('ar', t('subsAr'), t('subsAuto'), s.pref === 'ar');
      if (!ep.subAr && s.trState === 'running') h += `<div class="pv-mi dis"><span class="pv-mi-t">${esc(t('subsTranslating', { p: Math.round(s.trPct) }))}</span></div>`;
      else if (!ep.subAr && s.trState === 'fail') h += `<div class="pv-mi dis"><span class="pv-mi-t">${esc(t('subsTransFail'))}</span></div>`;
      const off = +(s.offset || 0);
      const offTxt = (off > 0 ? '+' : '') + off.toFixed(1) + 's';
      h += `<div class="pv-sync">` +
        `<span class="pv-sync-lbl">${esc(t('subsSync'))}</span>` +
        `<span class="pv-sync-btns">` +
          `<button type="button" class="pv-sync-btn" data-sync="-0.5" aria-label="-0.5s">−0.5s</button>` +
          `<button type="button" class="pv-sync-val" data-sync="0" title="${esc(t('subsReset'))}">${esc(offTxt)}</button>` +
          `<button type="button" class="pv-sync-btn" data-sync="0.5" aria-label="+0.5s">+0.5s</button>` +
        `</span>` +
      `</div>`;
    }
    UI.pMenuSub.innerHTML = h;
  }

  function buildSetMenu() {
    const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    let h = `<div class="pv-menu-hd">${esc(t('speedTitle'))}</div>`;
    speeds.forEach((r) => {
      const on = Math.abs((pp.speed || 1) - r) < 0.01;
      const label = r === 1 ? `${t('speedNormal')} (1×)` : `${r}×`;
      h += `<button type="button" class="pv-mi${on ? ' on' : ''}" data-speed="${r}" role="menuitemradio" aria-checked="${on ? 'true' : 'false'}">` +
        `<span class="pv-mi-t">${esc(label)}</span>${on ? I.check : ''}</button>`;
    });
    UI.pMenuSet.innerHTML = h;
  }

  function toggleMenu(which) {
    const menu = which === 'sub' ? UI.pMenuSub : UI.pMenuSet;
    const btn = which === 'sub' ? UI.pCc : UI.pSet;
    const willOpen = menu.hidden;
    closeMenus();
    UI.pVideoWrap.classList.remove('idle');
    clearTimeout(P.idleTimer); P.idleTimer = 0;
    if (!willOpen) { resetIdle(); return; }
    if (which === 'sub') buildSubMenu(); else buildSetMenu();
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  }

  function canIdle() {
    return P.open && P.hasSrc && !UI.pVideo.paused && !P.drag &&
      UI.pMenuSub.hidden && UI.pMenuSet.hidden && UI.pFall.hidden && UI.pBigPlay.hidden;
  }

  function resetIdle(show) {
    const w = UI.pVideoWrap;
    if (show) w.classList.remove('idle');
    clearTimeout(P.idleTimer); P.idleTimer = 0;
    if (!P.open) return;
    if (!canIdle()) { w.classList.remove('idle'); return; }
    P.idleTimer = setTimeout(() => {
      P.idleTimer = 0;
      if (canIdle()) UI.pVideoWrap.classList.add('idle');
    }, 2800);
  }

  function seekRtl() {
    try { return getComputedStyle(UI.pSeek).direction === 'rtl'; } catch (e) { return false; }
  }

  function seekFracFromX(clientX) {
    const r = UI.pSeek.getBoundingClientRect();
    if (!r.width) return 0;
    const f = seekRtl() ? (r.right - clientX) / r.width : (clientX - r.left) / r.width;
    return Math.min(1, Math.max(0, f));
  }

  function showTip(frac) {
    const r = UI.pSeek.getBoundingClientRect();
    const d = UI.pVideo.duration;
    UI.pTip.textContent = fmtDur(frac * ((isFinite(d) && d > 0) ? d : 0));
    UI.pTip.hidden = false;
    const tw = UI.pTip.offsetWidth || 40;
    const p = Math.min(Math.max(frac * r.width, tw / 2), Math.max(tw / 2, r.width - tw / 2));
    UI.pTip.style.insetInlineStart = p.toFixed(1) + 'px';
  }

  function previewSeek(frac) {
    P.previewFrac = frac;
    UI.pPlayed.style.width = (frac * 100).toFixed(3) + '%';
    showTip(frac);
    updateTimelineUI();
  }

  function commitSeek() {
    const v = UI.pVideo;
    const f = P.previewFrac;
    P.previewFrac = null;
    UI.pTip.hidden = true;
    if (f == null || !isFinite(v.duration) || v.duration <= 0) { updateTimelineUI(); return; }
    try { v.currentTime = Math.min(f * v.duration, Math.max(0, v.duration - 0.05)); } catch (e) { /* تجاهل */ }
    P.sub.curIdx = -2;
    updateTimelineUI();
    updateSubtitleDisplay(true);
  }

  function endSeekDrag(e, commit) {
    if (!P.drag) return;
    if (e && P.drag.id != null && e.pointerId != null && e.pointerId !== P.drag.id) return;
    P.drag = null;
    UI.pSeek.classList.remove('dragging');
    try {
      if (e && UI.pSeek.hasPointerCapture && UI.pSeek.hasPointerCapture(e.pointerId)) UI.pSeek.releasePointerCapture(e.pointerId);
    } catch (er) { /* تجاهل */ }
    if (commit) commitSeek();
    else { P.previewFrac = null; UI.pTip.hidden = true; updateTimelineUI(); }
    resetIdle();
  }

  function playerLoop() {
    if (!P.open) { P.raf = 0; return; }
    updateTimelineUI();
    updateSubtitleDisplay(false);
    P.raf = requestAnimationFrame(playerLoop);
  }

  function startPlayerLoop() {
    if (P.raf) return;
    P.raf = requestAnimationFrame(playerLoop);
  }

  // اختصارات لوحة المفاتيح أثناء فتح المشغّل
  function handlePlayerKey(e) {
    const k = e.key;
    const tgt = e.target;
    const tag = tgt && tgt.tagName ? tgt.tagName.toLowerCase() : '';
    const type = tgt && tgt.type ? String(tgt.type).toLowerCase() : '';
    const isRange = tag === 'input' && type === 'range';
    const isBtn = tag === 'button' || tag === 'a';
    if (k === ' ' || k === 'Spacebar' || k === 'Enter') {
      if (isBtn || k === 'Enter') return false; // اترك المتصفح ينفّذ النقر الطبيعي
      e.preventDefault(); togglePlay(); return true;
    }
    if (isRange && /^Arrow/.test(k)) return false; // شريط الصوت/التقدّم يتكفل به المتصفح
    switch (k) {
      case 'k': case 'K': e.preventDefault(); togglePlay(); return true;
      case 'ArrowLeft': case 'ArrowRight': {
        e.preventDefault();
        const rtl = document.documentElement.dir === 'rtl';
        const fwd = rtl ? k === 'ArrowLeft' : k === 'ArrowRight';
        seekBy(fwd ? 10 : -10);
        return true;
      }
      case 'ArrowUp': e.preventDefault(); nudgeVolume(0.05); return true;
      case 'ArrowDown': e.preventDefault(); nudgeVolume(-0.05); return true;
      case 'Home': e.preventDefault(); seekBy(0, { abs: 0 }); return true;
      case 'End': e.preventDefault(); seekBy(0, { abs: UI.pVideo.duration || 0 }); return true;
      case 'm': case 'M': e.preventDefault(); toggleMute(); return true;
      case 'f': case 'F': e.preventDefault(); toggleFullscreen(); return true;
      case 'c': case 'C': e.preventDefault(); cycleSubs(); return true;
      default: return false;
    }
  }

  function bindPlayer() {
    const v = UI.pVideo;
    const w = UI.pVideoWrap;

    v.addEventListener('loadedmetadata', () => {
      if (!P.open) return;
      applySpeed();
      applyVolume();
      if (P.pendingSeek > 0) {
        const d = v.duration;
        const t = (isFinite(d) && d > 0) ? Math.min(P.pendingSeek, Math.max(0, d - 4)) : P.pendingSeek;
        try { v.currentTime = t; } catch (e) { /* تجاهل */ }
      }
      P.pendingSeek = 0;
      P.sub.curIdx = -2;
      updateTimelineUI();
    });
    v.addEventListener('durationchange', () => { if (P.open) updateTimelineUI(); });
    v.addEventListener('progress', () => { if (P.open) updateTimelineUI(); });
    v.addEventListener('canplay', () => { if (P.open) { setLoading(false); updateTimelineUI(); } });
    v.addEventListener('play', () => { if (!P.open) return; updatePlayUI(); resetIdle(); });
    v.addEventListener('playing', () => {
      if (!P.open) return;
      setLoading(false);
      UI.pBigPlay.hidden = true;
      hideFallback();
      updatePlayUI();
      resetIdle();
    });
    // Only show the spinner for real buffering stalls, never behind the big play button
    v.addEventListener('waiting', () => { if (P.open && P.hasSrc && !v.paused && UI.pBigPlay.hidden) setLoading(true); });
    v.addEventListener('stalled', () => { if (P.open && P.hasSrc && !v.paused && UI.pBigPlay.hidden) setLoading(true); });
    v.addEventListener('error', () => {
      if (!P.open || !P.hasSrc) return;
      if (hls) return; // أخطاء hls.js تُعالج عبر Hls.Events.ERROR
      setLoading(false);
      showFallback(t('playErrTitle'), t('playErrText'), true);
      updatePlayUI();
      w.classList.remove('idle');
    });
    v.addEventListener('timeupdate', () => {
      if (!P.open || !P.hasSrc) return;
      if (!v.paused && v.readyState >= 3 && !UI.pLoading.hidden) setLoading(false);
      P.lastTime = v.currentTime || 0;
      const now = Date.now();
      if (now - P.saveAt > 4000) { P.saveAt = now; saveProgressNow(); }
      updateSubtitleDisplay(false);
      if (v.paused || P.drag) updateTimelineUI();
    });
    v.addEventListener('seeked', () => {
      if (!P.open) return;
      P.sub.curIdx = -2;
      updateTimelineUI();
      updateSubtitleDisplay(true);
    });
    v.addEventListener('pause', () => {
      if (!P.open) return;
      updatePlayUI();
      w.classList.remove('idle');
      if (P.hasSrc) saveProgressNow();
    });
    v.addEventListener('ended', () => {
      if (!P.open || !P.item) return;
      removeProgress(P.item);
      if (P.idx < P.eps.length - 1) {
        playIdx(P.idx + 1, 0, true);
      } else {
        P.hasSrc = false;
        setLoading(false);
        w.classList.remove('idle');
        updatePlayUI();
      }
    });

    // ── أزرار التحكم ──
    UI.pToggle.addEventListener('click', () => { togglePlay(); resetIdle(); });
    UI.pBack10.addEventListener('click', () => { seekBy(-10); resetIdle(); });
    UI.pFwd10.addEventListener('click', () => { seekBy(10); resetIdle(); });
    UI.pPrev.addEventListener('click', () => {
      if (P.idx > 0) { saveProgressNow(); playIdx(P.idx - 1, 0, true); }
    });
    UI.pNext.addEventListener('click', () => {
      if (P.idx < P.eps.length - 1) { saveProgressNow(); playIdx(P.idx + 1, 0, true); }
    });
    UI.pMute.addEventListener('click', () => { toggleMute(); resetIdle(); });
    UI.pVol.addEventListener('input', () => {
      pp.vol = Math.min(1, Math.max(0, +UI.pVol.value || 0));
      if (pp.vol > 0) { pp.muted = false; pp.lastVol = pp.vol; } else { pp.muted = true; }
      savePlayerPrefs();
      applyVolume();
      resetIdle();
    });
    UI.pVol.addEventListener('change', () => { flash(Math.round(pp.vol * 100) + '%'); });
    UI.pCc.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu('sub'); });
    UI.pSet.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu('set'); });
    UI.pMenuSub.addEventListener('click', (e) => {
      const sb = e.target.closest ? e.target.closest('[data-sync]') : null;
      if (sb && P.open) {
        const d = +sb.dataset.sync;
        P.sub.offset = d === 0 ? 0 : Math.min(60, Math.max(-60, Math.round(((P.sub.offset || 0) + d) * 10) / 10));
        P.sub.curIdx = -2;
        updateSubtitleDisplay(true);
        buildSubMenu();
        const off = P.sub.offset || 0;
        flash(`${t('subsSync')}: ${off > 0 ? '+' : ''}${off.toFixed(1)}s`);
        resetIdle();
        return;
      }
      const b = e.target.closest ? e.target.closest('[data-sub]') : null;
      if (!b || !P.open) return;
      setSubPref(b.dataset.sub);
      resetIdle();
    });
    UI.pMenuSet.addEventListener('click', (e) => {
      const b = e.target.closest ? e.target.closest('[data-speed]') : null;
      if (!b || !P.open) return;
      setSpeed(+b.dataset.speed);
      closeMenus();
      resetIdle();
    });
    UI.pFs.addEventListener('click', () => { toggleFullscreen(); resetIdle(); });
    UI.pPip.addEventListener('click', () => { togglePip(); resetIdle(); });
    UI.pInfo.addEventListener('click', () => {
      const it = P.item;
      if (!it) return;
      closePlayer();
      goTitle(it);
    });
    UI.pEps.addEventListener('click', (e) => {
      const b = e.target.closest ? e.target.closest('.ps-ep') : null;
      if (!b || !P.open) return;
      const i = +b.dataset.ep;
      if (i === P.idx) { togglePlay(); return; }
      saveProgressNow();
      playIdx(i, 0, true);
    });

    // ── شريط التقدّم ──
    UI.pSeek.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0) return;
      if (!P.open || !P.hasSrc || !UI.pFall.hidden || !isFinite(v.duration) || v.duration <= 0) return;
      P.drag = { id: e.pointerId };
      UI.pSeek.classList.add('dragging');
      w.classList.remove('idle');
      clearTimeout(P.idleTimer); P.idleTimer = 0;
      try { UI.pSeek.setPointerCapture(e.pointerId); } catch (er) { /* تجاهل */ }
      previewSeek(seekFracFromX(e.clientX));
      e.preventDefault();
    });
    UI.pSeek.addEventListener('pointermove', (e) => {
      if (!P.open || !isFinite(v.duration) || v.duration <= 0) return;
      const f = seekFracFromX(e.clientX);
      if (P.drag) { if (P.drag.id == null || e.pointerId === P.drag.id) previewSeek(f); return; }
      if (e.pointerType !== 'touch') showTip(f);
    });
    UI.pSeek.addEventListener('pointerleave', () => { if (!P.drag) UI.pTip.hidden = true; });
    UI.pSeek.addEventListener('pointerup', (e) => endSeekDrag(e, true));
    UI.pSeek.addEventListener('pointercancel', (e) => endSeekDrag(e, false));
    UI.pSeek.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); e.stopPropagation();
        const rtl = document.documentElement.dir === 'rtl';
        const fwd = rtl ? e.key === 'ArrowLeft' : e.key === 'ArrowRight';
        seekBy(fwd ? 10 : -10);
      } else if (e.key === 'Home') { e.preventDefault(); e.stopPropagation(); seekBy(0, { abs: 0 }); }
      else if (e.key === 'End') { e.preventDefault(); e.stopPropagation(); seekBy(0, { abs: v.duration || 0 }); }
    });

    // ── النقر على الفيديو (تبديل التشغيل / إظهار التحكم) ──
    v.addEventListener('click', () => {
      if (!P.open) return;
      if (w.classList.contains('idle')) { w.classList.remove('idle'); resetIdle(); return; }
      if (!UI.pMenuSub.hidden || !UI.pMenuSet.hidden) { closeMenus(); resetIdle(); return; }
      togglePlay();
      resetIdle();
    });
    v.addEventListener('dblclick', (e) => { e.preventDefault(); toggleFullscreen(); });

    // ── إخفاء/إظهار التحكم تلقائياً ──
    w.addEventListener('pointermove', () => {
      if (!P.open) return;
      const now = Date.now();
      if (w.classList.contains('idle')) { w.classList.remove('idle'); P.lastMove = 0; }
      if (now - P.lastMove < 180 && P.idleTimer) return;
      P.lastMove = now;
      resetIdle();
    });
    w.addEventListener('pointerdown', () => { if (P.open) { w.classList.remove('idle'); resetIdle(); } });
    UI.pMenuSub.addEventListener('focusin', () => { clearTimeout(P.idleTimer); P.idleTimer = 0; w.classList.remove('idle'); });
    UI.pMenuSet.addEventListener('focusin', () => { clearTimeout(P.idleTimer); P.idleTimer = 0; w.classList.remove('idle'); });

    // ── ملء الشاشة ──
    const onFsChange = () => { updateFsUI(); if (P.open) resetIdle(); };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);

    // ── عناصر ثابتة ──
    UI.pClose.addEventListener('click', () => closePlayer());
    UI.pMask.addEventListener('mousedown', (e) => { if (e.target === UI.pMask) closePlayer(); });
    UI.pBigPlay.addEventListener('click', () => {
      if (!P.eps.length) return;
      hideFallback();
      UI.pBigPlay.hidden = true;
      setLoading(true);
      tryPlay();
    });
    UI.pRetry.addEventListener('click', () => {
      if (!P.open || !P.eps[P.idx]) return;
      const back = P.lastTime > 3 ? P.lastTime : P.pendingSeek;
      playIdx(P.idx, back, true);
    });

    // إظهار زر صورة داخل صورة عند دعمه
    UI.pPip.hidden = !(document.pictureInPictureEnabled && typeof v.requestPictureInPicture === 'function');
    updateFsUI();
  }

  /* ======================= الرئيسية ======================= */
  function renderHero(items) {
    const box = $('#hero');
    if (!box) return;
    if (!items || !items.length) { box.remove(); return; }

    box.innerHTML =
      '<div class="hero-bg" id="heroBg"></div><div class="hero-shade"></div>' +
      '<div class="hero-in">' +
        '<div class="hero-art" id="heroArt"><img id="heroImg" alt="" decoding="async" draggable="false"></div>' +
        '<div class="hero-info">' +
          `<div class="hero-kicker"><span class="hero-badge">${esc(t('featured'))}</span><span id="heroKicker"></span></div>` +
          '<h1 class="hero-title" id="heroTitle" dir="auto"></h1>' +
          '<div class="hero-meta" id="heroMeta"></div>' +
          '<p class="hero-desc" id="heroDesc" dir="auto"></p>' +
          '<div class="hero-actions">' +
            `<button class="btn btn-primary" id="heroPlay" type="button">${I.play}<span>${esc(t('watchNow'))}</span></button>` +
            `<button class="btn btn-ghost" id="heroInfo" type="button">${I.info}<span>${esc(t('moreInfo'))}</span></button>` +
            `<button class="btn btn-ghost" id="heroSave" type="button">${I.bookmark}<span id="heroSaveTxt">${esc(t('saveAdd'))}</span></button>` +
          '</div>' +
        '</div>' +
      '</div>' +
      `<div class="hero-dots" id="heroDots" aria-label="${esc(t('heroDotsAria'))}"></div>`;

    const e = {
      bg: $('#heroBg'), art: $('#heroArt'), img: $('#heroImg'), kicker: $('#heroKicker'),
      title: $('#heroTitle'), meta: $('#heroMeta'), desc: $('#heroDesc'),
      play: $('#heroPlay'), info: $('#heroInfo'), save: $('#heroSave'), saveTxt: $('#heroSaveTxt'), dots: $('#heroDots'),
    };
    let i = 0;

    items.forEach((it, n) => {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = 'hero-dot';
      d.setAttribute('aria-label', t('dotAria', { n: n + 1, title: it.title }));
      d.addEventListener('click', () => { show(n); });
      e.dots.appendChild(d);
    });

    e.img.addEventListener('load', () => e.art.classList.remove('noimg'));
    e.img.addEventListener('error', () => e.art.classList.add('noimg'));

    function show(n) {
      i = (n + items.length) % items.length;
      const it = items[i];
      const bgUrl = it.backdrop || it.poster || '';
      if (bgUrl) {
        e.art.classList.remove('noimg');
        e.img.src = bgUrl;
        e.bg.style.backgroundImage = `url("${bgUrl.replace(/["\\()]/g, '')}")`;
      } else {
        e.art.classList.add('noimg');
        e.img.removeAttribute('src');
        e.bg.style.backgroundImage = '';
      }
      e.kicker.textContent = t(it.type === 'series' ? 'tagSeries' : 'tagMovie');
      e.title.textContent = it.title;
      const meta = [];
      if (it.rating > 0) meta.push(`<span class="hm-item rate">${I.star}<span dir="ltr">${(+it.rating).toFixed(1)}</span></span>`);
      if (it.year) meta.push(`<span class="hm-item">${esc(it.year)}</span>`);
      if (it.creator) meta.push(`<span class="hm-item">${esc(truncate(it.creator, 42))}</span>`);
      if (it.downloads) meta.push(`<span class="hm-item">${esc(viewsText(it.downloads))}</span>`);
      e.meta.innerHTML = meta.join('');
      e.meta.hidden = meta.length === 0;
      e.desc.textContent = it.desc ? truncate(it.desc, 300) : t('defaultDesc');
      const saved = isSaved(it);
      e.save.classList.toggle('on', saved);
      e.saveTxt.textContent = saved ? t('saveIn') : t('saveAdd');
      $$('.hero-dot', e.dots).forEach((d, k) => d.classList.toggle('on', k === i));
    }

    e.play.addEventListener('click', () => openPlayer(items[i]));
    if (e.info) e.info.addEventListener('click', () => goTitle(items[i]));
    e.save.addEventListener('click', () => { toggleSave(items[i]); });

    heroSync = () => {
      const s = isSaved(items[i]);
      e.save.classList.toggle('on', s);
      e.saveTxt.textContent = s ? t('saveIn') : t('saveAdd');
    };

    show(0);
  }

  function renderContinue() {
    const box = $('#continueBox');
    if (!box) return;
    const list = continueList();
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML =
      `<div class="sec-hd"><h2>${esc(t('continueTitle'))}</h2><span class="sec-meta push">${esc(t('continueMeta'))}</span></div>` +
      '<div class="grid"></div>';
    const grid = box.querySelector('.grid');
    const frag = document.createDocumentFragment();
    list.forEach((r) => {
      const item = {
        id: r.id, type: r.type || 'movie', title: r.title,
        year: r.year || '', creator: r.creator || '',
        rating: +r.rating || 0, downloads: +r.downloads || 0,
        poster: r.poster || '', backdrop: r.backdrop || '', card: r.card || '',
        _resume: { ep: r.ep | 0, t: +r.t || 0, season: r.season != null ? r.season : null },
      };
      frag.appendChild(cardEl(item, { progress: r }));
    });
    grid.appendChild(frag);
  }

  function renderHomeSection(sel, { title, items, link, linkText }) {
    const box = $(sel);
    if (!box) return;
    if (!items || !items.length) { box.remove(); return; }
    box.innerHTML =
      `<div class="sec-hd"><h2>${esc(title)}</h2><a class="sec-link push" href="${link}">${esc(linkText)}${I.arrowLeft}</a></div>` +
      '<div class="grid"></div>';
    const grid = box.querySelector('.grid');
    const frag = document.createDocumentFragment();
    items.forEach((it) => frag.appendChild(cardEl(it)));
    grid.appendChild(frag);
  }

  let homeToken = 0;

  function renderHome() {
    const tk = ++homeToken;
    UI.app.innerHTML =
      `<section class="hero" id="hero" aria-label="${esc(t('heroAria'))}"><div class="hero-loading"><span class="spinner"></span></div></section>` +
      '<div id="continueBox"></div>' +
      '<div id="secMovies"></div>' +
      '<div id="secRecent"></div>' +
      '<div id="secTopMovies"></div>' +
      '<div id="secSeries"></div>' +
      '<div id="secNewSeries"></div>' +
      '<div id="secTopSeries"></div>';
    refreshContinue = renderContinue;
    renderContinue();

    // 7 خانات عرض من 6 طلبات (الهيرو وقسم "أفلام رائجة" يتشاركان طلباً واحداً)
    const TOTAL = 7;
    let fails = 0, failedAll = false, firstErr = null;
    const isStale = () => tk !== homeToken || currentRoute !== 'home';
    const fail = (sel, err) => {
      if (isStale()) return;
      if (!firstErr && err) firstErr = err;
      if (failedAll) return;
      const box = $(sel);
      if (box) box.remove();
      fails++;
      if (fails >= TOTAL) {
        failedAll = true;
        refreshContinue = () => {};
        const cfgMsg = (firstErr && firstErr.type === 'config' && firstErr.message) ? firstErr.message : '';
        UI.app.innerHTML = stateHTML({
          icon: I.alert,
          title: t(cfgMsg ? 'configErrTitle' : 'homeErrTitle'),
          text: cfgMsg || t('homeErrText'),
          action: `<button class="btn btn-primary" type="button" id="homeRetry">${I.refresh}<span>${esc(t('retry'))}</span></button>`,
        });
        const b = $('#homeRetry');
        if (b) b.addEventListener('click', () => renderHome());
      }
    };
    const put = (sel, title, items, link, linkText) => {
      if (isStale() || failedAll) return;
      renderHomeSection(sel, { title, items: (items || []).slice(0, HOME_ROWS), link, linkText });
    };

    // المحتوى المميز + أفلام رائجة
    apiSearch({ type: 'movie', page: 1 })
      .then((res) => {
        if (isStale() || failedAll) return;
        const items = res.items.filter((x) => x.backdrop || x.poster).slice(0, 5);
        const withDesc = items.filter((x) => x.desc);
        renderHero(withDesc.length >= 3 ? withDesc : (items.length ? items : res.items.slice(0, 5)));
        put('#secMovies', t('secMovies'), res.items, '#/movies?reset=1', t('secMoviesLink'));
      })
      .catch((err) => { fail('#hero', err); fail('#secMovies', err); });

    // أحدث الأفلام
    apiSearch({ type: 'movie', sort: 'recent', page: 1 })
      .then((res) => put('#secRecent', t('secRecent'), res.items, '#/movies?genre=all&sort=recent', t('secRecentLink')))
      .catch((err) => fail('#secRecent', err));

    // أعلى الأفلام تقييماً
    apiSearch({ type: 'movie', sort: 'rating', page: 1 })
      .then((res) => put('#secTopMovies', t('secTopMovies'), res.items, '#/movies?genre=all&sort=rating', t('secTopMoviesLink')))
      .catch((err) => fail('#secTopMovies', err));

    // مسلسلات رائجة
    apiSearch({ type: 'series', page: 1 })
      .then((res) => put('#secSeries', t('secSeries'), res.items, '#/series?reset=1', t('secSeriesLink')))
      .catch((err) => fail('#secSeries', err));

    // أحدث المسلسلات
    apiSearch({ type: 'series', sort: 'recent', page: 1 })
      .then((res) => put('#secNewSeries', t('secNewSeries'), res.items, '#/series?genre=all&sort=recent', t('secNewSeriesLink')))
      .catch((err) => fail('#secNewSeries', err));

    // أعلى المسلسلات تقييماً
    apiSearch({ type: 'series', sort: 'rating', page: 1 })
      .then((res) => put('#secTopSeries', t('secTopSeries'), res.items, '#/series?genre=all&sort=rating', t('secTopSeriesLink')))
      .catch((err) => fail('#secTopSeries', err));
  }

  /* ======================= صفحات الكتالوج ======================= */
  function sortSelectHTML(current) {
    return Object.entries(SORTS)
      .map(([k, s]) => `<option value="${k}"${k === current ? ' selected' : ''}>${esc(t(s.key))}</option>`)
      .join('');
  }

  function renderCatalog(kind, params) {
    const isMovie = kind === 'movie';
    const st = isMovie ? state.movies : state.series;
    const genres = isMovie ? MOVIE_GENRES : SERIES_GENRES;
    const genreIds = genres.map((g) => g.id);
    if (params) {
      if (params.has('reset')) { st.genre = 'all'; st.sort = 'trending'; }
      const pg = params.get('genre');
      const ps = params.get('sort');
      if (pg && genreIds.includes(pg)) st.genre = pg;
      if (ps && SORTS[ps]) st.sort = ps;
    }
    // مزامنة الفلاتر مع الرابط حتى يعمل التحديث والمشاركة بنفس العرض
    const syncHash = () => {
      const next = `#/${isMovie ? 'movies' : 'series'}?genre=${encodeURIComponent(st.genre)}&sort=${encodeURIComponent(st.sort)}`;
      try { history.replaceState(null, '', next); } catch (e) { /* تجاهل */ }
    };

    UI.app.innerHTML =
      '<div class="page-hd"><div>' +
        `<h1 class="page-title">${esc(isMovie ? t('moviesTitle') : t('seriesTitle'))}</h1>` +
        `<p class="seo">${esc(isMovie ? t('moviesSeo') : t('seriesSeo'))}</p>` +
      '</div></div>' +
      '<div class="toolbar">' +
        `<div class="tagrow" id="chips" role="tablist" aria-label="${esc(t('genresAria'))}"></div>` +
        `<label class="sortbox"><span class="sr-only">${esc(t('sortAria'))}</span><select id="sortSel">${sortSelectHTML(st.sort)}</select>${I.chevron}</label>` +
      '</div>' +
      '<div class="sec-hd list-hd"><h2 id="listTitle"></h2><span class="sec-meta push" id="listMeta"></span></div>' +
      '<div id="listBox"></div>';

    const chips = $('#chips');
    genres.forEach((g) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tag' + (g.id === st.genre ? ' on' : '');
      b.textContent = t(g.key);
      b.dataset.id = g.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', g.id === st.genre ? 'true' : 'false');
      b.addEventListener('click', () => {
        if (st.genre === g.id) return;
        st.genre = g.id;
        $$('.tag', chips).forEach((x) => {
          const on = x.dataset.id === g.id;
          x.classList.toggle('on', on);
          x.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        syncHash();
        start();
      });
      chips.appendChild(b);
    });

    const listBox = $('#listBox');
    let list = null;

    function updateHead() {
      const titleEl = $('#listTitle'), metaEl = $('#listMeta');
      if (!titleEl && !metaEl) return;
      const g = genres.find((x) => x.id === st.genre) || genres[0];
      if (titleEl) {
        titleEl.textContent = g.id === 'all'
          ? t(SORTS[st.sort].key) + ' — ' + t(isMovie ? 'catalogMovies' : 'catalogSeries')
          : t(g.key);
      }
      if (metaEl) metaEl.textContent = (list && list.numFound) ? resultCount(list.numFound) : '';
    }

    function start() {
      if (list) list.reset();
      syncHash();
      list = new List({ el: listBox, type: isMovie ? 'movie' : 'series', genre: st.genre, sort: st.sort });
      list.onUpdate = updateHead;
      updateHead();
      list.loadNext();
    }

    $('#sortSel').addEventListener('change', (ev) => {
      st.sort = SORTS[ev.target.value] ? ev.target.value : 'trending';
      start();
    });

    start();
  }

  /* ======================= صفحة الترتيب (حسب السنة) ======================= */
  function renderRankings(params) {
    const st = state.rankings;
    const curYear = String(new Date().getFullYear());
    if (params) {
      const pt = (params.get('type') || '').toLowerCase();
      if (pt === 'tv' || pt === 'series' || pt === 'shows') st.type = 'series';
      else if (pt === 'movie' || pt === 'movies') st.type = 'movie';
      const py = params.get('year') || '';
      if (/^\d{4}$/.test(py)) {
        const n = +py;
        if (n >= RANK_YEAR_MIN && n <= +curYear) st.year = String(n);
      }
      const pg = params.get('genre');
      if (pg && GENRE_LIST.some((g) => g.id === pg)) st.genre = pg;
    }
    const years = [];
    for (let y = +curYear; y >= RANK_YEAR_MIN; y--) years.push(String(y));
    if (!years.includes(st.year)) st.year = curYear;

    const syncHash = () => {
      const qs = new URLSearchParams();
      qs.set('type', st.type === 'series' ? 'tv' : 'movie');
      qs.set('year', st.year);
      qs.set('genre', st.genre);
      try { history.replaceState(null, '', '#/rankings?' + qs.toString()); } catch (e) { /* تجاهل */ }
    };

    UI.app.innerHTML =
      '<div class="page-hd"><div>' +
        `<h1 class="page-title">${esc(t('rankingsTitle'))}</h1>` +
        `<p class="seo">${esc(t('rankingsSeo'))}</p>` +
      '</div></div>' +
      '<div class="rank-bar">' +
        `<div class="seg" id="rankType" role="tablist" aria-label="${esc(t('typeLabel'))}">` +
          `<button type="button" role="tab" data-type="movie">${esc(t('moviesTitle'))}</button>` +
          `<button type="button" role="tab" data-type="series">${esc(t('seriesTitle'))}</button>` +
        '</div>' +
        `<label class="sortbox rank-year"><span class="rank-lbl">${esc(t('yearLabel'))}</span><select id="rankYear">` +
          years.map((y) => `<option value="${y}"${y === st.year ? ' selected' : ''}>${y}</option>`).join('') +
        `</select>${I.chevron}</label>` +
      '</div>' +
      `<div class="toolbar"><div class="tagrow" id="rankChips" role="tablist" aria-label="${esc(t('genresAria'))}"></div></div>` +
      '<div class="sec-hd list-hd"><h2 id="rankTitle"></h2><span class="sec-meta push" id="rankMeta"></span></div>' +
      '<div id="rankBox"></div>';

    const chips = $('#rankChips');
    GENRE_LIST.forEach((g) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tag' + (g.id === st.genre ? ' on' : '');
      b.textContent = t(g.key);
      b.dataset.id = g.id;
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', g.id === st.genre ? 'true' : 'false');
      b.addEventListener('click', () => {
        if (st.genre === g.id) return;
        st.genre = g.id;
        $$('.tag', chips).forEach((x) => {
          const on = x.dataset.id === g.id;
          x.classList.toggle('on', on);
          x.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        start();
      });
      chips.appendChild(b);
    });

    const listBox = $('#rankBox');
    let list = null;

    function updateHead() {
      const titleEl = $('#rankTitle'), metaEl = $('#rankMeta');
      if (!titleEl && !metaEl) return;
      const isMovie = st.type === 'movie';
      const g = GENRE_LIST.find((x) => x.id === st.genre) || GENRE_LIST[0];
      const name = g.id === 'all' ? (isMovie ? t('catalogMovies') : t('catalogSeries')) : t(g.key);
      if (titleEl) titleEl.textContent = t('rankHeading', { year: st.year, name });
      if (metaEl) metaEl.textContent = (list && list.numFound) ? resultCount(list.numFound) : '';
    }

    function start() {
      if (list) list.reset();
      syncHash();
      const isMovie = st.type === 'movie';
      list = new List({
        el: listBox,
        type: isMovie ? 'movie' : 'series',
        genre: st.genre,
        sort: 'trending',
        year: st.year,
        numbered: true,
        emptyTitle: t('rankEmptyTitle', { year: st.year }),
        emptyText: t('rankEmptyText'),
      });
      list.onUpdate = updateHead;
      updateHead();
      list.loadNext();
    }

    const typeBtns = $$('#rankType [data-type]');
    const syncTypeUI = () => {
      typeBtns.forEach((x) => {
        const on = x.dataset.type === st.type;
        x.classList.toggle('on', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    };
    syncTypeUI();
    $('#rankType').addEventListener('click', (ev) => {
      const b = ev.target.closest ? ev.target.closest('[data-type]') : null;
      if (!b || st.type === b.dataset.type) return;
      st.type = b.dataset.type;
      syncTypeUI();
      start();
    });

    $('#rankYear').addEventListener('change', (ev) => {
      const y = ev.target.value;
      if (!years.includes(y) || st.year === y) return;
      st.year = y;
      start();
    });

    start();
  }

  /* ======================= صفحة البحث ======================= */
  function renderSearch(params) {
    const qRaw = (params.get('q') || '').trim();
    const term = qRaw.replace(/\s+/g, ' ').trim();
    if (!term) {
      UI.app.innerHTML =
        `<div class="page-hd"><div><h1 class="page-title">${esc(t('searchTitle'))}</h1>` +
        `<p class="seo">${esc(t('searchSeoEmpty'))}</p></div></div>` +
        stateHTML({ icon: I.search, title: t('searchEmptyTitle'), text: t('searchEmptyText') });
      return;
    }

    UI.app.innerHTML =
      `<div class="page-hd"><div><h1 class="page-title">${esc(t('searchResultsTitle', { q: qRaw }))}</h1>` +
      `<p class="seo">${esc(t('searchSeo'))}</p></div></div>` +
      '<div id="secM"></div><div id="secS"></div><div id="searchEmpty" hidden></div>';

    const status = { movie: null, series: null };
    const syncEmpty = () => {
      const secM = $('#secM'), secS = $('#secS'), empty = $('#searchEmpty');
      if (!secM || !secS || !empty) return;
      const mDone = status.movie !== null, sDone = status.series !== null;
      const mN = status.movie || 0, sN = status.series || 0;
      if (mDone && sDone) {
        if (mN === 0 && sN === 0) {
          secM.hidden = true;
          secS.hidden = true;
          empty.hidden = false;
          empty.innerHTML = stateHTML({ icon: I.search, title: t('emptyTitle'), text: t('emptyText') });
        } else {
          secM.hidden = mN === 0;
          secS.hidden = sN === 0;
          empty.hidden = true;
        }
      } else {
        // While one section is still loading, hide the finished empty one if the other already has hits
        if (mDone && mN === 0 && sN > 0) secM.hidden = true;
        if (sDone && sN === 0 && mN > 0) secS.hidden = true;
      }
    };

    const mk = (sel, type, title) => {
      const box = $(sel);
      if (!box) return;
      box.innerHTML = `<div class="sec-hd"><h2>${title}</h2><span class="sec-meta push" data-meta></span></div><div data-list></div>`;
      const list = new List({ el: box.querySelector('[data-list]'), type, q: term });
      list.onUpdate = () => {
        const m = box.querySelector('[data-meta]');
        if (m) m.textContent = list.numFound ? resultCount(list.numFound) : (list.page ? t('noResults') : '');
        if (list.page) { status[type] = list.items.length; syncEmpty(); }
      };
      list.loadNext();
    };
    mk('#secM', 'movie', esc(t('moviesTitle')));
    mk('#secS', 'series', esc(t('seriesTitle')));
  }

  /* ======================= صفحة قائمتي ======================= */
  function renderWatchlist() {
    const items = watchlist.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
    let html = `<div class="page-hd"><div><h1 class="page-title">${esc(t('wlTitle'))}</h1>` +
      `<p class="seo">${esc(t('wlSeo'))}</p></div></div>`;

    if (!items.length) {
      html += stateHTML({
        icon: I.bookmark,
        title: t('wlEmptyTitle'),
        text: t('wlEmptyText'),
        action: `<a class="btn btn-primary" href="#/movies">${I.film}<span>${esc(t('browseMovies'))}</span></a>`,
      });
      UI.app.innerHTML = html;
      return;
    }

    html += `<div class="sec-hd list-hd"><h2>${esc(t('wlSavedTitle'))}</h2>` +
      `<span class="sec-meta push">${esc(itemCountText(items.length))}</span></div>` +
      '<div class="grid" id="wlGrid"></div>';
    UI.app.innerHTML = html;

    const grid = $('#wlGrid');
    const frag = document.createDocumentFragment();
    items.forEach((it) => {
      frag.appendChild(cardEl({
        id: it.id, type: it.type || 'movie', title: it.title,
        year: it.year || '', creator: it.creator || '',
        rating: +it.rating || 0, downloads: +it.downloads || 0,
        poster: it.poster || '', backdrop: it.backdrop || '', card: it.card || '',
      }));
    });
    grid.appendChild(frag);
  }

  /* ======================= صفحة المحتوى (فيلم / مسلسل) ======================= */
  let titleToken = 0;
  let titleRefresh = () => {};

  function countEps(isSeries, n) {
    const key = isSeries ? (n === 1 ? 'episodesOne' : 'episodesCount') : (n === 1 ? 'partsOne' : 'partsCount');
    return t(key, { n: fmtNum(n) });
  }

  function titleSkeletonHTML() {
    return '<div class="tp tp-loading" aria-busy="true">' +
      '<div class="tp-in">' +
        '<div class="tp-poster sk"></div>' +
        '<div class="tp-main">' +
          '<div class="sk-line" style="width:130px;height:22px"></div>' +
          '<div class="sk-line" style="width:58%;height:34px;margin-top:14px"></div>' +
          '<div class="sk-line" style="width:42%;height:14px;margin-top:12px"></div>' +
          '<div class="sk-line" style="width:92%;height:14px;margin-top:20px"></div>' +
          '<div class="sk-line" style="width:86%;height:14px;margin-top:10px"></div>' +
          '<div class="sk-line" style="width:60%;height:14px;margin-top:10px"></div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  async function renderTitle(id, params) {
    const tk = ++titleToken;
    const type = params.get('type') === 'series' ? 'series' : 'movie';
    const isSeries = type === 'series';
    titleRefresh = () => {};
    UI.app.innerHTML = titleSkeletonHTML();

    let detail = null, detailErr = null;
    try { detail = await fetchDetail(type, id); }
    catch (e) { detailErr = e; }
    if (tk !== titleToken || currentRoute !== 'title') return;

    if (!detail) {
      const notFound = detailErr && detailErr.status === 404;
      const cfgErr = detailErr && detailErr.type === 'config';
      document.title = (notFound ? t('titleNotFound') : cfgErr ? t('configErrTitle') : t('loadErrTitle')) + ' | ' + t('brandName');
      const errMsg = (cfgErr && detailErr.message) ? detailErr.message : '';
      UI.app.innerHTML = '<div class="tp tp-err">' + stateHTML({
        icon: I.film,
        title: notFound ? t('titleNotFound') : cfgErr ? t('configErrTitle') : t('loadErrTitle'),
        text: notFound ? t('titleNotFoundText') : (errMsg || t('loadErrText')),
        action: `<a class="btn btn-primary" href="#/home">${esc(t('navHome'))}</a>`,
      }) + '</div>';
      return;
    }

    const item = itemFromDetail(detail, type);
    syncSavedArt(item);
    document.title = t('titleDetails', { title: item.title });

    // المواسم (للمسلسلات)
    const seasons = [];
    if (isSeries) {
      (Array.isArray(detail.seasons) ? detail.seasons : []).forEach((s) => {
        const n = +s.season_number;
        if (n >= 1 && !seasons.some((x) => +x.season_number === n)) seasons.push(s);
      });
      seasons.sort((a, b) => +a.season_number - +b.season_number);
      if (!seasons.length) seasons.push({ season_number: 1, name: 'Season 1', episode_count: detail.number_of_episodes || 0 });
    }

    // الحالة المشتركة لبيانات المصادر المحلولة لكل موسم
    const pr0 = getProgress(item);
    let curSeason = null;
    if (isSeries) {
      curSeason = Math.max(1, +(pr0 && pr0.season != null ? pr0.season : 1) || 1);
      if (!seasons.some((s) => +s.season_number === curSeason)) curSeason = +seasons[0].season_number || 1;
    }
    const seasonData = new Map();     // seasonNumber (0 للأفلام) -> { eps, source, quality, subtitles, error }
    const loadingSeasons = new Set();

    async function loadSeason(sn, fresh) {
      const key = isSeries ? Math.max(1, +sn || 1) : 0;
      if (loadingSeasons.has(key) || (!fresh && seasonData.has(key))) return;
      loadingSeasons.add(key);
      const tmdbSeasonP = isSeries ? fetchTmdbSeason(item.id, key) : Promise.resolve(null);
      let rec;
      let needsEnrich = false;
      try {
        // fast=1 يفعّل زر المشاهدة فور وصول أول مصدر شغّال، ثم تكتمل باقي المصادر والترجمات في الخلفية
        const [data, tmdbSe] = await Promise.all([
          resolveSeason(type, item.id, key || 1, fresh, true),
          tmdbSeasonP,
        ]);
        if (isSeries && tmdbSe && Array.isArray(data.eps)) applyTmdbSeasonToEps(data.eps, tmdbSe, key);
        rec = {
          eps: data.eps, source: data.src, quality: data.quality,
          subtitles: data.subtitles, subtitlesPending: !!data.subtitlesPending, error: null,
        };
        needsEnrich = !!(data.partial || data.subtitlesPending);
      } catch (e) {
        rec = { eps: [], source: null, quality: '', subtitles: [], subtitlesPending: false, error: e };
      }
      loadingSeasons.delete(key);
      if (tk !== titleToken || currentRoute !== 'title') return;
      seasonData.set(key, rec);
      updateActionUI();
      renderEpsList();

      if (needsEnrich) {
        Promise.all([resolveSeason(type, item.id, key || 1, false, false), tmdbSeasonP]).then(([full, tmdbSe]) => {
          if (isSeries && tmdbSe && full && Array.isArray(full.eps)) applyTmdbSeasonToEps(full.eps, tmdbSe, key);
          enrichOpenPlayer(item, key || 1, full);
          if (tk !== titleToken || currentRoute !== 'title') return;
          if (!full || !Array.isArray(full.eps) || !full.eps.length) {
            const prev = seasonData.get(key);
            if (prev) { prev.subtitlesPending = false; updateFacts(); }
            return;
          }
          seasonData.set(key, {
            eps: full.eps, source: full.src, quality: full.quality,
            subtitles: full.subtitles, subtitlesPending: false, error: null,
          });
          updateActionUI();
          renderEpsList();
        }).catch(() => {
          if (tk !== titleToken || currentRoute !== 'title') return;
          const prev = seasonData.get(key);
          if (prev) { prev.subtitlesPending = false; updateFacts(); }
        });
      }
    }

    function curKey() { return isSeries ? Math.max(1, +curSeason || 1) : 0; }
    function curData() { return seasonData.get(curKey()) || null; }
    function curEps() { const d = curData(); return d && d.eps ? d.eps : []; }

    // ── حقول التفاصيل ──
    const facts = [];
    facts.push({ k: t('typeLabel'), v: t(isSeries ? 'tagSeries' : 'tagMovie') });
    if (item.date || item.year) facts.push({ k: t('releaseDate'), v: item.date || item.year });
    const runtimeMin = isSeries ? (+((detail.episode_run_time || [])[0]) || 0) : (+detail.runtime || 0);
    if (runtimeMin) facts.push({ k: t('runtime'), v: fmtRuntime(runtimeMin) });
    if (isSeries) {
      if (detail.number_of_seasons) facts.push({ k: t(detail.number_of_seasons === 1 ? 'seasonWord' : 'seasonsWord'), v: String(detail.number_of_seasons) });
      if (detail.number_of_episodes) facts.push({ k: t('episodesTitle'), v: countEps(true, detail.number_of_episodes) });
    }
    facts.push({ k: t('quality'), v: '—', vid: 'tpFactQuality' });
    const studios = Array.isArray(detail.production_companies) ? detail.production_companies.filter(Boolean).slice(0, 2).join(', ') : '';
    if (studios) facts.push({ k: t('studio'), v: studios });
    const countries = ((detail.production_countries || [])[0]) || ((detail.origin_country || [])[0]) || '';
    if (countries) facts.push({ k: t('countryLabel'), v: countries });
    if (detail.original_language) facts.push({ k: t('language'), v: String(detail.original_language).toUpperCase() });
    if (detail.status) facts.push({ k: t('statusLabel'), v: detail.status });
    if (item.rating > 0) facts.push({ k: t('ratingLabel'), v: (+item.rating).toFixed(1) + ' / 10' + (item.downloads ? ' (' + fmtNum(item.downloads) + ')' : ''), ltr: true });
    facts.push({ k: t('subtitlesLabel'), v: '…', vid: 'tpFactSubs' });
    if (detail.imdb_id) facts.push({ k: 'IMDb', v: detail.imdb_id, ltr: true });

    const credits = [];
    if (!isSeries && detail.director && detail.director.length) credits.push({ k: t('director'), v: detail.director.join(', ') });
    if (isSeries && detail.creators && detail.creators.length) credits.push({ k: t('creator'), v: detail.creators.join(', ') });
    if (detail.cast && detail.cast.length) credits.push({ k: t('cast'), v: detail.cast.slice(0, 6).join(', ') });

    const genreNames = (detail.genres || []).map((g) => cleanText(g && g.name)).filter(Boolean);
    const backdrop = item.backdrop || item.poster || '';
    const poster = item.backdrop || item.poster || '';

    const kicker =
      `<span class="ptag${isSeries ? ' is-series' : ''}">${esc(t(isSeries ? 'tagSeries' : 'tagMovie'))}</span>` +
      (item.rating > 0 ? `<span class="tp-pill">${I.star}<span>${(+item.rating).toFixed(1)}</span></span>` : '') +
      (item.year ? `<span class="tp-pill">${esc(item.year)}</span>` : '') +
      `<span class="tp-pill cc" id="tpCcPill" hidden>CC · ${esc(t('subsAvailable'))}</span>`;

    const metaBits = [];
    if (item.year) metaBits.push(`<span>${esc(item.year)}</span>`);
    if (isSeries) {
      if (detail.number_of_seasons) metaBits.push(`<span>${esc(t('nEpisodes', { n: detail.number_of_episodes ? fmtNum(detail.number_of_episodes) : (detail.number_of_seasons + ' ×') }))}</span>`);
    } else if (runtimeMin) metaBits.push(`<span>${esc(fmtRuntime(runtimeMin))}</span>`);
    if (item.creator) metaBits.push(`<span dir="auto">${esc(item.creator)}</span>`);
    if (item.rating > 0) metaBits.push(`<span dir="ltr">${esc((+item.rating).toFixed(1) + ' / 10')}</span>`);

    UI.app.innerHTML =
      '<div class="tp" id="tpRoot">' +
        `<div class="tp-bg"${backdrop ? ` style="background-image:url(&quot;${esc(backdrop)}&quot;)"` : ''}></div><div class="tp-shade"></div>` +
        '<div class="tp-in">' +
          `<div class="tp-poster${poster ? '' : ' noimg'}" id="tpPoster">` +
            (poster ? `<img src="${esc(poster)}" alt="${esc(item.title)}" decoding="async">` : '') +
          '</div>' +
          '<div class="tp-main">' +
            `<div class="tp-kicker">${kicker}</div>` +
            `<h1 class="tp-title" dir="auto">${esc(item.title)}</h1>` +
            (detail.tagline ? `<p class="tp-tagline" dir="auto">${esc(detail.tagline)}</p>` : '') +
            (metaBits.length ? `<div class="tp-meta">${metaBits.join('<i class="tp-dot"></i>')}</div>` : '') +
            (item.desc
              ? `<p class="tp-desc clamp" id="tpDesc" dir="auto">${esc(item.desc)}</p><button class="tp-more" id="tpMore" type="button" hidden>${esc(t('readMore'))}</button>`
              : '') +
            '<div class="tp-actions">' +
              `<button class="btn btn-primary" id="tpPlay" type="button">${I.play}<span id="tpPlayTxt"></span></button>` +
              `<button class="btn btn-ghost" id="tpSave" type="button">${I.bookmark}<span id="tpSaveTxt"></span></button>` +
              `<a class="btn btn-ghost" href="${esc(tmdbWebUrl(item))}" target="_blank" rel="noopener">${esc(t('sourceLink'))}</a>` +
            '</div>' +
            '<div class="tp-resume" id="tpResume" hidden><span id="tpResumeTxt"></span><span class="tp-rbar"><i id="tpResumeBar"></i></span></div>' +
            (credits.length ? `<div class="tp-credits">${credits.map((c) => `<span><b>${esc(c.k)}:</b> <bdi dir="auto">${esc(c.v)}</bdi></span>`).join('')}</div>` : '') +
            (genreNames.length ? `<div class="tp-genres">${genreNames.map((g) => `<span class="tp-gen">${esc(g)}</span>`).join('')}</div>` : '') +
          '</div>' +
        '</div>' +
        '<div class="tp-body">' +
          '<section class="tp-section">' +
            `<h2 class="tp-h2">${esc(t('detailsTitle'))}</h2>` +
            `<div class="tp-facts">${facts.map((f) => `<div class="tp-fact"><span class="k">${esc(f.k)}</span><span class="v"${f.vid ? ` id="${f.vid}"` : ''}${f.ltr ? ' dir="ltr"' : ''}>${esc(f.v)}</span></div>`).join('')}</div>` +
          '</section>' +
          '<section class="tp-section" id="tpEpsSec">' +
            `<div class="tp-sec-hd"><h2 class="tp-h2">${esc(t(isSeries ? 'episodesTitle' : 'partsTitle'))}</h2>` +
              `<span class="tp-count" id="tpCount"></span></div>` +
            '<div class="tp-seasons" id="tpSeasons" hidden></div>' +
            '<div class="ep-filter-wrap" id="tpFilterWrap" hidden>' +
              '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
              `<input class="ep-filter" id="tpFilter" type="search" placeholder="${esc(t('filterEps'))}" aria-label="${esc(t('filterEps'))}" autocomplete="off">` +
            '</div>' +
            '<div class="ep-list" id="tpEpsList"></div>' +
          '</section>' +
        '</div>' +
      '</div>';

    // صورة الغلاف
    const posterEl = $('#tpPoster'), pimg = posterEl ? posterEl.querySelector('img') : null;
    if (pimg) pimg.addEventListener('error', () => posterEl.classList.add('noimg'), { once: true });

    // الوصف: زر "قراءة المزيد" عند تجاوز الحد
    const descEl = $('#tpDesc'), moreBtn = $('#tpMore');
    if (descEl && moreBtn) {
      requestAnimationFrame(() => {
        if (descEl.isConnected && descEl.scrollHeight > descEl.clientHeight + 4) moreBtn.hidden = false;
      });
      moreBtn.addEventListener('click', () => {
        const clamped = descEl.classList.toggle('clamp');
        moreBtn.textContent = t(clamped ? 'readMore' : 'readLess');
      });
    }

    // ── الأزرار والحالة ──
    const playBtn = $('#tpPlay'), playTxt = $('#tpPlayTxt');
    const saveBtn = $('#tpSave'), saveTxt = $('#tpSaveTxt');
    const resBox = $('#tpResume'), resTxt = $('#tpResumeTxt'), resBar = $('#tpResumeBar');
    const listEl = $('#tpEpsList'), seasonsEl = $('#tpSeasons'), filterWrap = $('#tpFilterWrap'), filterEl = $('#tpFilter');
    const countEl = $('#tpCount');
    let filterText = '';

    function updateSaveUI() {
      const on = isSaved(item);
      saveBtn.classList.toggle('on', on);
      saveBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      saveTxt.textContent = on ? t('saveIn') : t('saveAdd');
    }

    function updateFacts() {
      const d = curData();
      const subs = (d && Array.isArray(d.subtitles)) ? d.subtitles : [];
      const hasSubs = subs.length > 0;
      const hasEn = subs.some((x) => x && x.lang === 'en');
      const hasAr = subs.some((x) => x && x.lang === 'ar');
      const subLabel = !hasSubs ? t('subsUnavailable')
        : (hasEn && hasAr ? t('subsEnAr') : hasAr ? t('subsArOriginal') : t('subsAvailable'));
      const eps = (d && Array.isArray(d.eps)) ? d.eps : [];
      const cur = currentEp();
      const liveQuality = (cur && eps[cur.i] && eps[cur.i].quality) || (eps[0] && eps[0].quality) || (d && d.quality) || '';
      const qEl = $('#tpFactQuality');
      if (qEl) qEl.textContent = liveQuality ? liveQuality : (d ? '—' : '…');
      const sEl = $('#tpFactSubs');
      if (sEl) sEl.textContent = (!d || (!hasSubs && d.subtitlesPending)) ? '…' : subLabel;
      const cc = $('#tpCcPill');
      if (cc) {
        cc.hidden = !hasSubs;
        if (hasSubs) cc.textContent = 'CC · ' + subLabel;
      }
    }

    function currentEp() {
      const eps = curEps();
      const pr = getProgress(item);
      if (!pr || !eps.length) return null;
      if (isSeries && pr.season != null && +pr.season !== +curSeason) return null;
      return { pr, i: Math.min(eps.length - 1, Math.max(0, pr.ep | 0)) };
    }

    function updateActionUI() {
      const eps = curEps();
      const d = curData();
      const hasEps = eps.length > 0;
      playBtn.disabled = !hasEps;
      if (!d) {
        playTxt.textContent = t('loading');
        resBox.hidden = true;
      } else if (!hasEps) {
        playTxt.textContent = t('unavailableTitle');
        resBox.hidden = true;
      } else {
        const c = currentEp();
        if (c && c.pr.t > 3) {
          playTxt.textContent = t('continueWatching');
          const e = eps[c.i];
          resTxt.textContent = t('resumeFrom', { label: (e && (e.full || e.name)) || '' }) + ' · ' + t('watchedPct', { p: Math.round(progressPct(c.pr)) });
          resBar.style.width = progressPct(c.pr).toFixed(1) + '%';
          resBox.hidden = false;
        } else {
          playTxt.textContent = t('watchNow');
          resBox.hidden = true;
        }
      }
      if (countEl) {
        if (isSeries) countEl.textContent = hasEps ? countEps(true, eps.length) : (d ? '' : '…');
        else countEl.textContent = eps.length > 1 ? countEps(false, eps.length) : '';
      }
      if (filterWrap) filterWrap.hidden = eps.length <= 8;
      updateSaveUI();
      updateFacts();
    }

    function renderSeasonTabs() {
      if (!isSeries || seasons.length <= 1) { seasonsEl.hidden = true; seasonsEl.innerHTML = ''; return; }
      seasonsEl.hidden = false;
      seasonsEl.innerHTML = seasons.map((s) => {
        const n = +s.season_number;
        return `<button type="button" class="tag${n === +curSeason ? ' on' : ''}" data-season="${n}">${esc(t('seasonN', { n }))}</button>`;
      }).join('');
    }

    function renderEpsList() {
      const d = curData();
      if (!d) {
        listEl.innerHTML = `<div class="tp-empty"><span class="spinner sm"></span> ${esc(t('loading'))}</div>`;
        return;
      }
      const eps = d.eps || [];
      if (!eps.length) {
        const msg = (d.error && d.error.type === 'config' && d.error.message) ? d.error.message : (t('unavailableTitle') + ' — ' + t('unavailableText'));
        const canRetry = !(d.error && d.error.type === 'config');
        listEl.innerHTML = `<div class="tp-empty">${esc(msg)}${canRetry ? ` <button type="button" class="link-btn" data-retry-season>${esc(t('retry'))}</button>` : ''}</div>`;
        return;
      }
      const c = currentEp();
      const activeI = (c && c.pr.t > 3) ? c.i : -1;
      const q = filterText;
      let html = '';
      eps.forEach((e, i) => {
        if (q) {
          const hay = (e.name + ' ' + e.full + ' ' + e.short + ' ' + (e.overview || '')).toLowerCase();
          if (hay.indexOf(q) < 0) return;
        }
        const inProg = c && c.i === i && c.pr.t > 3;
        const nm = isSeries ? e.name : (e.full || e.name);
        const lead = e.still
          ? `<span class="ep-thumb"><img src="${esc(e.still)}" alt="" loading="lazy" decoding="async"><span class="ep-thumb-num">${esc(e.short || String(i + 1))}</span></span>`
          : `<span class="ep-num">${esc(e.short || String(i + 1))}</span>`;
        const epMin = e.dur ? Math.round(e.dur / 60) : 0;
        html += `<button type="button" class="ep-row${i === activeI ? ' on' : ''}${e.still ? ' has-thumb' : ''}" data-ep="${i}">` +
          lead +
          '<span class="ep-info">' +
            `<span class="ep-name" dir="auto">${esc(nm || '')}</span>` +
            (e.overview ? `<span class="ep-desc" dir="auto">${esc(e.overview)}</span>` : '') +
            '<span class="ep-meta">' +
              (e.airDate ? `<span dir="ltr">${esc(e.airDate)}</span>` : '') +
              (epMin ? `<span dir="ltr">${esc(fmtRuntime(epMin))}</span>` : '') +
              (e.rating > 0 ? `<span class="ep-rate" dir="ltr">★ ${(+e.rating).toFixed(1)}</span>` : '') +
              (hasAnySub(e) ? `<span class="ep-cc" title="${esc(t('subsInfo', { v: e.subAr ? (e.sub ? t('subsEnAr') : t('subsArOriginal')) : t('subsAvailable') }))}">CC</span>` : '') +
              (e.source ? `<span class="ep-src">${esc(e.source)}${e.quality ? ' · ' + esc(e.quality) : ''}</span>` : '') +
              (inProg ? `<span class="ep-prog">${esc(t('watchedPct', { p: Math.round(progressPct(c.pr)) }))}</span>` : '') +
            '</span>' +
          '</span>' +
          `<span class="ep-play">${I.play}</span>` +
        '</button>';
      });
      listEl.innerHTML = html || `<div class="tp-empty">${esc(t('noResults'))}</div>`;
    }

    seasonsEl.addEventListener('click', (e) => {
      const b = e.target.closest ? e.target.closest('[data-season]') : null;
      if (!b) return;
      const sn = +b.dataset.season;
      if (sn === +curSeason) return;
      curSeason = sn;
      filterText = '';
      if (filterEl) filterEl.value = '';
      renderSeasonTabs();
      updateActionUI();
      renderEpsList();
      loadSeason(curSeason);
    });

    if (filterEl) filterEl.addEventListener('input', () => { filterText = filterEl.value.trim().toLowerCase(); renderEpsList(); });

    listEl.addEventListener('click', (e) => {
      const rb = e.target.closest ? e.target.closest('[data-retry-season]') : null;
      if (rb) {
        const k = isSeries ? Math.max(1, +curSeason || 1) : 0;
        seasonData.delete(k);
        updateActionUI();
        renderEpsList();
        loadSeason(curSeason, true);
        return;
      }
      const b = e.target.closest ? e.target.closest('.ep-row') : null;
      if (!b) return;
      const eps = curEps();
      const i = +b.dataset.ep;
      if (!eps[i]) return;
      const pr = getProgress(item);
      const same = pr && (pr.ep | 0) === i && (!isSeries || pr.season == null || +pr.season === +curSeason);
      openPlayer(item, { eps, season: curSeason, resume: { ep: i, t: same ? (+pr.t || 0) : 0, season: curSeason } });
    });

    playBtn.addEventListener('click', () => {
      const eps = curEps();
      if (!eps.length) return;
      const c = currentEp();
      if (c && c.pr.t > 3) openPlayer(item, { eps, season: curSeason, resume: { ep: c.i, t: +c.pr.t || 0, season: curSeason } });
      else openPlayer(item, { eps, season: curSeason });
    });
    saveBtn.addEventListener('click', () => { toggleSave(item); updateSaveUI(); });

    renderSeasonTabs();
    updateActionUI();
    renderEpsList();
    loadSeason(curSeason);

    titleRefresh = () => {
      if (currentRoute !== 'title' || tk !== titleToken) return;
      updateActionUI();
      renderEpsList();
    };
  }

  /* ======================= الصفحات القانونية (الخصوصية والشروط) ======================= */
  const LEGAL = {
    privacy: {
      en: {
        title: 'Privacy Policy',
        updated: 'Last updated: December 21, 2026',
        intro: '35mm is designed with privacy in mind. You do not need an account, email address, or payment details to browse or watch content on this site.',
        sections: [
          {
            h: '1. Data We Collect',
            p: ['We do not collect, sell, or store personal profiles on our servers. There are no sign-ups, login forms, newsletters, or tracking cookies operated by 35mm.'],
          },
          {
            h: '2. Local Browser Storage',
            p: ['To remember your preferences and viewing progress, 35mm stores data strictly on your own device using your browser’s localStorage and IndexedDB:'],
            list: [
              'Interface language preference (English or Arabic).',
              'My List (saved movies and TV series).',
              'Watch progress (last season, episode, and playback timestamp).',
              'Player preferences (volume, mute state, playback speed, subtitle language).',
              'Cached subtitle files and auto-translations (stored temporarily in IndexedDB for up to 7 days).',
            ],
            note: 'You can clear all saved data at any time by clearing site data in your browser settings.',
          },
          {
            h: '3. Server Logs & Technical Requests',
            p: ['When your browser requests pages, catalog metadata, subtitles, or proxied media streams, standard technical request data (such as IP address, user agent, requested URL, and timestamp) may be processed temporarily by our hosting provider (e.g., Vercel or the Node server host) for routing, security, and abuse prevention.'],
          },
          {
            h: '4. Third-Party Services',
            p: ['35mm relies on external services to deliver catalog data, typography, subtitles, translations, and video streams. Those services operate under their own privacy policies:'],
            list: [
              'TMDB (The Movie Database) — catalog metadata, posters, backdrops, and episode guides. This product uses the TMDB API but is not endorsed or certified by TMDB.',
              'Google Fonts — web typography loaded directly from Google.',
              'Subtitle providers (OpenSubtitles / Stremio subtitle mirror) — subtitle text fetched via our server.',
              'Google Translate — called from your browser only when auto-translating English subtitles into Arabic and no native Arabic subtitle is available.',
              'Third-party VOD stream hosts — media playlists and segments fetched through our signed proxy endpoint.',
            ],
          },
          {
            h: '5. Children’s Privacy',
            p: ['35mm does not knowingly collect any personal information from anyone, including children under 13. Adult catalog titles are excluded from TMDB discovery and search queries.'],
          },
          {
            h: '6. Changes to This Policy',
            p: ['We may update this Privacy Policy from time to time. Changes take effect as soon as they are posted on this page with an updated date.'],
          },
        ],
      },
      ar: {
        title: 'سياسة الخصوصية',
        updated: 'آخر تحديث: 21 ديسمبر 2026',
        intro: 'تم تصميم 35mm مع مراعاة الخصوصية. لا تحتاج إلى إنشاء حساب أو إدخال بريد إلكتروني أو بيانات دفع لتصفح الموقع أو المشاهدة.',
        sections: [
          {
            h: '1. البيانات التي نجمعها',
            p: ['نحن لا نجمع ولا نبيع ولا نخزّن أي ملفات شخصية أو حسابات مستخدمين على خوادمنا. لا توجد تسجيلات دخول أو نشرات بريدية أو ملفات تتبّع (\u2066Tracking Cookies\u2069) خاصة بـ \u206635mm\u2069.'],
          },
          {
            h: '2. التخزين المحلي في المتصفح',
            p: ['لحفظ تفضيلاتك وتقدّم المشاهدة، يخزّن الموقع بيانات محلياً على جهازك فقط عبر التخزين المحلي (\u2066localStorage\u2069) وقاعدة البيانات (\u2066IndexedDB\u2069):'],
            list: [
              'لغة الواجهة (الإنجليزية أو العربية).',
              '«قائمتي» (الأفلام والمسلسلات المحفوظة).',
              'تقدّم المشاهدة (الموسم والحلقة وزمن التوقف).',
              'إعدادات المشغّل (الصوت، الكتم، سرعة التشغيل، تفضيل الترجمة).',
              'ملفات الترجمة والترجمات الآلية المؤقتة (تُحفظ في \u2066IndexedDB\u2069 لمدة أقصاها 7 أيام).',
            ],
            note: 'يمكنك حذف جميع البيانات المحفوظة في أي وقت من خلال مسح بيانات الموقع في إعدادات متصفحك.',
          },
          {
            h: '3. سجلات الخادم والطلبات التقنية',
            p: ['عند تحميل الصفحات أو بيانات الكتالوج أو الترجمة أو تمرير البث عبر البروكسي، قد يعالج مزوّد الاستضافة (مثل \u2066Vercel\u2069 أو خادم \u2066Node\u2069) بيانات الطلب التقنية المعتادة (مثل عنوان \u2066IP\u2069، نوع المتصفح، الرابط المطلوب، والتوقيت) بشكل مؤقت لأغراض التوجيه والأمان ومنع إساءة الاستخدام.'],
          },
          {
            h: '4. خدمات الطرف الثالث',
            p: ['يعتمد \u206635mm\u2069 على خدمات خارجية لتوفير البيانات والخطوط والترجمات والبث، وتخضع هذه الخدمات لسياسات الخصوصية الخاصة بها:'],
            list: [
              'قاعدة بيانات الأفلام (\u2066TMDB\u2069): بيانات الكتالوج والصور ومعلومات الحلقات. يستخدم هذا الموقع واجهة \u2066TMDB\u2069 لكنه غير تابع لها ولا معتمد منها.',
              'خطوط \u2066Google Fonts\u2069: خطوط الويب التي تُحمَّل مباشرة من \u2066Google\u2069.',
              'خدمات الترجمة (\u2066OpenSubtitles / Stremio\u2069): لجلب ملفات الترجمة عبر الخادم.',
              'خدمة \u2066Google Translate\u2069: تُستخدم من المتصفح فقط عند ترجمة الترجمة الإنجليزية إلى العربية آلياً في حال عدم توفّر ترجمة عربية أصلية.',
              'خوادم بث \u2066VOD\u2069 خارجية: تُمرَّر قوائم ومقاطع البث منها عبر بروكسي موقّع.',
            ],
          },
          {
            h: '5. خصوصية الأطفال',
            p: ['لا يجمع 35mm عمداً أي بيانات شخصية من أي شخص بما في ذلك الأطفال دون سن 13 عاماً، كما يتم استبعاد المحتوى للبالغين من استعلامات الكتالوج والبحث في TMDB.'],
          },
          {
            h: '6. تحديثات السياسة',
            p: ['قد نقوم بتحديث سياسة الخصوصية من وقت لآخر، وتصبح التعديلات سارية فور نشرها في هذه الصفحة مع تحديث التاريخ أعلاه.'],
          },
        ],
      },
    },
    terms: {
      en: {
        title: 'Terms of Use',
        updated: 'Last updated: December 21, 2026',
        intro: 'By accessing or using 35mm, you agree to be bound by these Terms of Use. If you do not agree with any part of these terms, please do not use the site.',
        sections: [
          {
            h: '1. Nature of the Service',
            p: ['35mm is a catalog and streaming interface. Metadata, artwork, ratings, and episode information are provided by TMDB. 35mm does not host, upload, store, or distribute any video files on its own servers; playable streams are aggregated from publicly reachable third-party sources and routed via a signed proxy endpoint for browser playback compatibility.'],
          },
          {
            h: '2. Copyright & Takedown Requests',
            p: ['35mm respects intellectual property rights. Because video files are hosted by independent third parties, copyright holders should direct removal requests for underlying files to the originating host. If you believe a title reference or external source link displayed by this site should be removed or disabled, please contact the site administrator operating this deployment with the title URL and proof of ownership.'],
          },
          {
            h: '3. Acceptable Use',
            p: ['You agree to use 35mm only for lawful, personal, non-commercial viewing, and you agree not to:'],
            list: [
              'Abuse, overload, or bypass the signed proxy endpoint (/api/vod/proxy).',
              'Scrape, mirror, or redistribute the service or API responses programmatically without permission.',
              'Attempt to probe, exploit, or interfere with the site’s servers, source files, or security controls.',
            ],
          },
          {
            h: '4. Third-Party Content & Availability',
            p: ['External streams, subtitles, and metadata come from third-party providers beyond our control. We do not guarantee the availability, accuracy, video quality, language, or legality of any third-party stream in your jurisdiction. You are responsible for ensuring your use complies with the laws of your country.'],
          },
          {
            h: '5. Disclaimer of Warranties',
            p: ['The site and all features are provided “as is” and “as available” without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, or uninterrupted operation.'],
          },
          {
            h: '6. Limitation of Liability',
            p: ['To the maximum extent permitted by law, 35mm and its operators shall not be liable for any direct, indirect, incidental, or consequential damages arising from your use of, or inability to use, the site or any third-party content referenced through it.'],
          },
          {
            h: '7. Modifications',
            p: ['We may modify these Terms of Use at any time without prior notice. Continued use of the site after updates are published constitutes acceptance of the revised terms.'],
          },
        ],
      },
      ar: {
        title: 'شروط الاستخدام',
        updated: 'آخر تحديث: 21 ديسمبر 2026',
        intro: 'بدخولك إلى موقع 35mm أو استخدامه، فإنك توافق على الالتزام بشروط الاستخدام هذه. إذا كنت لا توافق على أي جزء منها، يُرجى عدم استخدام الموقع.',
        sections: [
          {
            h: '1. طبيعة الخدمة',
            p: ['35mm هو واجهة تصفح ومشاهدة فقط. يتم جلب البيانات والصور والتقييمات وتفاصيل الحلقات من TMDB. لا يستضيف الموقع ولا يرفع ولا يخزّن أي ملفات فيديو على خوادمه الخاصة؛ إذ تُجمَّع روابط البث من مصادر خارجية وتُمرَّر عبر بروكسي موقّع لضمان توافق التشغيل داخل المتصفح.'],
          },
          {
            h: '2. حقوق الملكية الفكرية وطلبات الإزالة',
            p: ['يحترم 35mm حقوق الملكية الفكرية. وبما أن ملفات الفيديو مستضافة لدى أطراف ثالثة مستقلة، ينبغي توجيه طلبات حذف الملفات الأصلية إلى الجهة المستضيفة لها مباشرة. وإذا رأيت أن هناك مرجعاً أو رابط مصدر خارجي يجب تعطيله أو إزالته من هذا الموقع، يُرجى التواصل مع مشغّل الموقع مرفقاً رابط الصفحة وإثبات الملكية.'],
          },
          {
            h: '3. الاستخدام المقبول',
            p: ['توافق على استخدام 35mm للمشاهدة الشخصية غير التجارية وبشكل قانوني فقط، وتتعهد بعدم:'],
            list: [
              'إساءة استخدام أو إغراق أو محاولة تجاوز توقيع نقطة البروكسي (\u2066/api/vod/proxy\u2069).',
              'جمع البيانات (\u2066Scraping\u2069) أو إعادة توزيع الخدمة أو استجابات الـ \u2066API\u2069 آلياً دون إذن.',
              'محاولة فحص أو استغلال أو تعطيل خوادم الموقع أو ملفاته أو إجراءات الأمان الخاصة به.',
            ],
          },
          {
            h: '4. محتوى الطرف الثالث والتوفّر',
            p: ['تأتي مصادر البث والترجمات والبيانات من مزوّدين خارجيين خارج نطاق سيطرتنا. لا نضمن استمرارية أو دقة أو جودة أو لغة أو قانونية أي بث خارجي في بلدك، وتقع على عاتقك مسؤولية التأكد من توافق استخدامك مع القوانين المحلية المعمول بها.'],
          },
          {
            h: '5. إخلاء المسؤولية عن الضمانات',
            p: ['يُقدَّم الموقع وجميع ميزاته «كما هو» و«حسب التوفّر» دون أي ضمانات صريحة أو ضمنية، بما في ذلك ضمان التشغيل المستمر أو الملاءمة لغرض معيّن.'],
          },
          {
            h: '6. حدود المسؤولية',
            p: ['إلى أقصى حد يسمح به القانون، لا يتحمل موقع 35mm أو مشغّلوه أي مسؤولية عن أي أضرار مباشرة أو غير مباشرة أو عرضية تنشأ عن استخدامك للموقع أو عدم القدرة على استخدامه أو عن أي محتوى تابع لأطراف ثالثة.'],
          },
          {
            h: '7. تعديل الشروط',
            p: ['يحق لنا تعديل شروط الاستخدام في أي وقت دون إشعار مسبق، ويُعد استمرارك في استخدام الموقع بعد نشر التعديلات موافقةً على الشروط المحدّثة.'],
          },
        ],
      },
    },
  };

  function renderLegal(kind) {
    const doc = (LEGAL[kind] && (LEGAL[kind][LANG] || LEGAL[kind].en)) || LEGAL.privacy.en;
    const isPrivacy = kind === 'privacy';
    const body = doc.sections.map((s) => (
      '<section class="legal-sec">' +
        `<h2>${esc(s.h)}</h2>` +
        (s.p || []).map((txt) => `<p>${esc(txt)}</p>`).join('') +
        (s.list ? `<ul>${s.list.map((li) => `<li>${esc(li)}</li>`).join('')}</ul>` : '') +
        (s.note ? `<p class="legal-note">${esc(s.note)}</p>` : '') +
      '</section>'
    )).join('');

    UI.app.innerHTML =
      '<div class="legal">' +
        '<div class="legal-hd">' +
          '<div class="seg legal-tabs" role="tablist">' +
            `<a class="legal-tab${isPrivacy ? ' on' : ''}" href="#/privacy" role="tab" aria-selected="${isPrivacy ? 'true' : 'false'}">${esc(t('navPrivacy'))}</a>` +
            `<a class="legal-tab${!isPrivacy ? ' on' : ''}" href="#/terms" role="tab" aria-selected="${!isPrivacy ? 'true' : 'false'}">${esc(t('navTerms'))}</a>` +
          '</div>' +
          `<h1 class="page-title">${esc(doc.title)}</h1>` +
          `<p class="legal-updated">${esc(doc.updated)}</p>` +
          `<p class="legal-intro">${esc(doc.intro)}</p>` +
        '</div>' +
        `<div class="legal-card">${body}</div>` +
      '</div>';
  }

  /* ======================= التوجيه ======================= */
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const qi = h.indexOf('?');
    const rawPath = (qi >= 0 ? h.slice(0, qi) : h).replace(/\/+$/, '');
    const params = new URLSearchParams(qi >= 0 ? h.slice(qi + 1) : '');
    if (/^title\//i.test(rawPath)) {
      let id = rawPath.slice(6);
      try { id = decodeURIComponent(id); } catch (e) { /* اتركه كما هو */ }
      return { path: 'title', params, id };
    }
    return { path: rawPath.toLowerCase() || 'home', params };
  }

  function setActiveNav(name) {
    const key = ['home', 'movies', 'series', 'rankings', 'watchlist'].includes(name) ? name : '';
    $$('.side-item').forEach((a) => a.classList.toggle('active', a.dataset.nav === key));
    document.title = t(ROUTE_TITLES[name] || 'titleHome');
  }

  function router() {
    const { path, params, id } = parseHash();
    const name = ['home', 'movies', 'series', 'rankings', 'watchlist', 'search', 'title', 'privacy', 'terms'].includes(path) ? path : 'home';
    currentRoute = name;
    heroSync = null;
    refreshContinue = () => {};
    if (name !== 'title') titleRefresh = () => {};
    setActiveNav(name);
    closeDrawer();
    closeMobileSearch();
    if (P.open) closePlayer(false);
    if (name === 'search') {
      UI.searchInput.value = params.get('q') || '';
      updateSearchClear();
    } else if (UI.searchInput.value) {
      UI.searchInput.value = '';
      updateSearchClear();
    }
    try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch (e) { try { window.scrollTo(0, 0); } catch (e2) { /* تجاهل */ } }

    switch (name) {
      case 'movies': renderCatalog('movie', params); break;
      case 'series': renderCatalog('series', params); break;
      case 'rankings': renderRankings(params); break;
      case 'search': renderSearch(params); break;
      case 'watchlist': renderWatchlist(); break;
      case 'privacy': renderLegal('privacy'); break;
      case 'terms': renderLegal('terms'); break;
      case 'title':
        if (id) { titleToken++; renderTitle(id, params); } else renderHome();
        break;
      default: renderHome();
    }
  }

  /* ======================= الهيدر والقائمة الجانبية ======================= */
  /* ======================= اللغة ======================= */
  function applyStatic() {
    const root = document.documentElement;
    root.lang = LANG;
    root.dir = LANG === 'ar' ? 'rtl' : 'ltr';
    const md = $('meta[name="description"]');
    if (md) md.setAttribute('content', t('metaDesc'));
    $$('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
    $$('[data-i18n-title]').forEach((el) => el.setAttribute('title', t(el.dataset.i18nTitle)));
    $$('[data-i18n-ph]').forEach((el) => el.setAttribute('placeholder', t(el.dataset.i18nPh)));
  }

  function setLang(next) {
    LANG = next === 'ar' ? 'ar' : 'en';
    try { localStorage.setItem(LS_LANG, LANG); } catch (e) { /* تجاهل */ }
    // مسح كاش الحلقات المحلي حتى تُعاد تسمية الحلقات والمواسم باللغة الجديدة فوراً
    seasonCache.clear();
    applyStatic();
    if (P.open) closePlayer(true);
    router();
  }

  function updateSearchClear() { UI.searchClear.hidden = !UI.searchInput.value; }

  function closeMobileSearch() { UI.head.classList.remove('search-open'); }

  function isMobileDrawer() { return window.matchMedia('(max-width:1023px)').matches; }

  function openMobileDrawer() {
    UI.side.classList.add('open');
    UI.mask.hidden = false;
    document.body.classList.add('no-scroll');
    UI.burger.setAttribute('aria-expanded', 'true');
  }

  function closeDrawer() {
    UI.side.classList.remove('open');
    UI.mask.hidden = true;
    if (!P.open) document.body.classList.remove('no-scroll');
    UI.burger.setAttribute('aria-expanded',
      (!isMobileDrawer() && document.body.classList.contains('rail-open')) ? 'true' : 'false');
  }

  function submitSearch() {
    const raw = UI.searchInput.value.trim();
    if (!raw) { UI.searchInput.focus(); return; }
    closeMobileSearch();
    const target = '#/search?q=' + encodeURIComponent(raw);
    if (location.hash === target) router(); else location.hash = target;
  }

  function bindHeader() {
    UI.searchForm.addEventListener('submit', (e) => { e.preventDefault(); submitSearch(); });
    UI.searchInput.addEventListener('input', updateSearchClear);
    UI.searchClear.addEventListener('click', () => {
      UI.searchInput.value = '';
      updateSearchClear();
      UI.searchInput.focus();
    });
    UI.searchToggle.addEventListener('click', () => {
      UI.head.classList.add('search-open');
      UI.searchInput.focus();
    });
    UI.searchBack.addEventListener('click', () => closeMobileSearch());
    UI.burger.addEventListener('click', () => {
      if (isMobileDrawer()) {
        if (UI.side.classList.contains('open')) closeDrawer(); else openMobileDrawer();
      } else {
        const on = document.body.classList.toggle('rail-open');
        UI.burger.setAttribute('aria-expanded', on ? 'true' : 'false');
      }
    });
    UI.mask.addEventListener('click', closeDrawer);
    const sideClose = $('#sideClose');
    if (sideClose) sideClose.addEventListener('click', closeDrawer);
    const langBtn = $('#langBtn');
    if (langBtn) langBtn.addEventListener('click', () => setLang(LANG === 'ar' ? 'en' : 'ar'));
    window.addEventListener('resize', debounce(() => {
      if (!isMobileDrawer()) closeDrawer();
    }, 80));
  }

  function bindGlobal() {
    // فتح المشغّل / الحفظ من البطاقات
    UI.app.addEventListener('click', (e) => {
      const card = e.target.closest ? e.target.closest('.item') : null;
      if (!card || !UI.app.contains(card)) return;
      const item = card._item;
      if (!item) return;
      const bm = e.target.closest('.bm');
      if (bm) { e.preventDefault(); e.stopPropagation(); toggleSave(item); return; }
      if (P.open) return;
      // بطاقات "متابعة المشاهدة" تستأنف التشغيل مباشرة، وبقية البطاقات تفتح صفحة المحتوى
      if (item._resume) openPlayer(item, { resume: item._resume }); else goTitle(item);
    });
    UI.app.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest ? e.target.closest('.item') : null;
      if (!card || (e.target.closest && e.target.closest('.bm'))) return;
      e.preventDefault();
      const item = card._item;
      if (!item || P.open) return;
      if (item._resume) openPlayer(item, { resume: item._resume }); else goTitle(item);
    });
    // إخفاء صور الحلقات التالفة إن فشل تحميلها من TMDB
    document.addEventListener('error', (e) => {
      const img = e.target;
      if (img && img.tagName === 'IMG' && img.closest && img.closest('.ep-thumb, .ps-thumb')) {
        img.remove();
      }
    }, true);
    // إغلاق القائمة الجانبية عند التنقل بأي رابط داخلي
    document.addEventListener('click', (e) => {
      const a = e.target.closest ? e.target.closest('a[href^="#/"]') : null;
      if (a) { closeDrawer(); closeMobileSearch(); }
    });
    document.addEventListener('keydown', (e) => {
      if (P.open) {
        if (!e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey && handlePlayerKey(e)) return;
      }
      if (e.key !== 'Escape') return;
      if (P.open) {
        if (isFs()) { closeMenus(); return; } // دع المتصفح يخرج من ملء الشاشة دون إغلاق المشغّل
        if (!UI.pMenuSub.hidden || !UI.pMenuSet.hidden) { closeMenus(); resetIdle(); return; }
        closePlayer(); return;
      }
      if (UI.head.classList.contains('search-open')) { closeMobileSearch(); return; }
      if (UI.side.classList.contains('open')) closeDrawer();
    });
  }

  /* ======================= التشغيل ======================= */
  function init() {
    try { LANG = localStorage.getItem(LS_LANG) === 'ar' ? 'ar' : 'en'; } catch (e) { LANG = 'en'; }
    applyStatic();
    loadStores();
    loadPlayerPrefs();
    refreshWlBadge();
    bindHeader();
    bindPlayer();
    bindGlobal();
    window.addEventListener('hashchange', router);
    if (!location.hash || location.hash === '#' || location.hash === '#/') {
      try { history.replaceState(null, '', '#/home'); } catch (e) { /* تجاهل */ }
    }
    router();
  }

  init();
})();
