(() => {
  'use strict';

  const API = 'https://www.googleapis.com/youtube/v3';
  const KEY_STORE = 'forge_viral_radar_browser_key_v1';
  const HISTORY_STORE = 'forge_viral_radar_history_v1';
  const DAILY_STORE = 'forge_viral_radar_daily_v1:';
  const $ = id => document.getElementById(id);
  const number = value => Number(value || 0);
  let currentVideos = [];
  let todayVideos = [];
  let currentChannel = null;
  let toastTimer = null;
  let dailyScope = '';

  const NICHE_TERMS = {
    all: { ar: 'فيديوهات جديدة انتشرت', en: 'viral new videos' },
    science: { ar: 'علوم تجربة علمية معلومة غريبة', en: 'science experiment fascinating facts' },
    technology: { ar: 'ذكاء اصطناعي تقنية تكنولوجيا', en: 'AI technology breakthrough' },
    education: { ar: 'شرح تعليمي معلومة مفيدة', en: 'educational explainer learning' },
    psychology: { ar: 'علم النفس سلوك الإنسان', en: 'psychology human behavior' },
    gaming: { ar: 'ألعاب جيمز تحدي', en: 'gaming challenge gameplay' },
    stories: { ar: 'قصة غريبة غموض تحقيق', en: 'mystery true story investigation' },
    business: { ar: 'مشاريع فلوس بزنس', en: 'business entrepreneurship money' },
    howto: { ar: 'طريقة عمل اصنع بنفسك', en: 'how to tutorial DIY' },
    entertainment: { ar: 'ترفيه تحدي كوميديا', en: 'entertainment challenge comedy' },
    news: { ar: 'أخبار حدث عاجل', en: 'news latest events' }
  };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }
  function formatNumber(value) {
    const n = number(value);
    if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return Math.round(n).toLocaleString();
  }
  function formatAge(date) {
    const hours = Math.max(0, (Date.now() - new Date(date).getTime()) / 3600000);
    if (hours < 1) return Math.max(1, Math.round(hours * 60)) + 'm ago';
    if (hours < 48) return Math.round(hours) + 'h ago';
    return Math.floor(hours / 24) + 'd ago';
  }
  function formatDuration(iso) {
    const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!m) return '—';
    const h = Number(m[1] || 0), min = Number(m[2] || 0), sec = Number(m[3] || 0);
    return h ? h + ':' + String(min).padStart(2, '0') + ':' + String(sec).padStart(2, '0') :
      min + ':' + String(sec).padStart(2, '0');
  }
  function toast(message) {
    const el = $('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function getKey() {
    return localStorage.getItem(KEY_STORE) || '';
  }
  function setStatus(text) { $('scanState').textContent = text; }
  function loadHistory() {
    try { return JSON.parse(localStorage.getItem(HISTORY_STORE) || '{}'); }
    catch { return {}; }
  }
  function saveHistory(data) {
    const ids = Object.keys(data).sort((a, b) => number(data[b].lastAt) - number(data[a].lastAt));
    ids.slice(250).forEach(id => delete data[id]);
    localStorage.setItem(HISTORY_STORE, JSON.stringify(data));
    $('trackedCount').textContent = Object.keys(data).length.toString();
  }
  function recordSnapshot(video) {
    const history = loadHistory();
    const id = video.videoId;
    const now = Date.now();
    const old = history[id] || null;
    let observedVph = null;
    let deltaHours = null;
    if (old && now > number(old.lastAt) + 60000 && number(video.views) >= number(old.lastViews)) {
      deltaHours = (now - number(old.lastAt)) / 3600000;
      observedVph = (number(video.views) - number(old.lastViews)) / Math.max(deltaHours, 1 / 60);
    }
    const snapshots = old && Array.isArray(old.snapshots) ? old.snapshots.slice(-3) : [];
    snapshots.push({ at: now, views: number(video.views) });
    history[id] = {
      firstAt: old ? number(old.firstAt) : now,
      firstViews: old ? number(old.firstViews) : number(video.views),
      lastAt: now,
      lastViews: number(video.views),
      snapshots
    };
    video.observedVph = observedVph;
    video.snapshotDeltaHours = deltaHours;
    video.snapshotCount = snapshots.length;
    video.historyStartViews = history[id].firstViews;
    video.historyStartAt = history[id].firstAt;
    saveHistory(history);
  }
  function breakoutScore(video) {
    const ageHours = Math.max(0.25, (Date.now() - new Date(video.publishedAt).getTime()) / 3600000);
    const vph = video.observedVph == null ? number(video.views) / ageHours : number(video.observedVph);
    const viewsPerSub = video.subscribers > 0 ? number(video.views) / video.subscribers : 0;
    const engagement = number(video.likes + video.comments) / Math.max(1, number(video.views));
    const velocityScore = Math.min(30, Math.log10(vph + 1) * 7);
    const reachScore = video.subscribers > 0 ? Math.min(35, Math.max(0, Math.log10(viewsPerSub + 1) * 17)) : 10;
    const engagementScore = Math.min(15, engagement * 1200);
    const freshnessScore = Math.max(0, 15 - Math.log2(ageHours + 1) * 2.2);
    const newChannelBonus = video.channelAgeDays <= 90 ? 8 : 0;
    const firstUploadBonus = video.channelVideoCount === 1 ? 10 : 0;
    const lowUploadBonus = video.channelVideoCount > 1 && video.channelVideoCount <= 3 ? 4 : 0;
    const measuredBonus = video.observedVph == null ? 0 : 5;
    return Math.round(Math.max(0, Math.min(100, velocityScore + reachScore + engagementScore + freshnessScore + newChannelBonus + firstUploadBonus + lowUploadBonus + measuredBonus)));
  }
  function decorateVideo(video) {
    const ageHours = Math.max(0.25, (Date.now() - new Date(video.publishedAt).getTime()) / 3600000);
    video.ageHours = ageHours;
    video.lifetimeVph = number(video.views) / ageHours;
    video.viewsPerSub = video.subscribers > 0 ? number(video.views) / video.subscribers : null;
    video.engagement = (number(video.likes) + number(video.comments)) / Math.max(1, number(video.views));
    video.score = breakoutScore(video);
    video.newChannel = video.channelAgeDays <= 90;
    video.firstUpload = video.channelVideoCount === 1;
    video.lowUploadCount = video.channelVideoCount > 1 && video.channelVideoCount <= 3;
    return video;
  }

  async function api(resource, params) {
    const key = getKey();
    if (!key) throw new Error('Add your YouTube API key in API SETTINGS first.');
    const cleanParams = Object.fromEntries(Object.entries(params).filter(entry => entry[1] !== undefined && entry[1] !== null && entry[1] !== ''));
    cleanParams.key = key;
    const query = new URLSearchParams(cleanParams);
    const response = await fetch(API + '/' + resource + '?' + query.toString());
    const data = await response.json();
    if (!response.ok) {
      const reason = data && data.error && data.error.errors && data.error.errors[0] && data.error.errors[0].reason;
      const message = data && data.error && data.error.message || 'YouTube API request failed.';
      if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
        throw new Error('YouTube API search quota reached. Google projects have a separate daily search.list limit; check Google Cloud Quotas.');
      }
      if (reason === 'keyInvalid') throw new Error('Google rejected this API key. Check that it is correct and YouTube Data API v3 is enabled.');
      if (reason === 'ipRefererBlocked') throw new Error('Google blocked this key because its website restriction does not allow this FORGE Pages address.');
      throw new Error(message + (reason ? ' (' + reason + ')' : ''));
    }
    return data;
  }

  async function enrichVideos(items) {
    const ids = items.map(item => item.id && item.id.videoId).filter(Boolean);
    if (!ids.length) return [];
    const [videoData] = await Promise.all([
      api('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(','), maxResults: ids.length })
    ]);
    const videos = videoData.items || [];
    const channelIds = Array.from(new Set(videos.map(v => v.snippet && v.snippet.channelId).filter(Boolean)));
    let channels = [];
    if (channelIds.length) {
      const channelData = await api('channels', { part: 'snippet,statistics,contentDetails', id: channelIds.join(','), maxResults: channelIds.length });
      channels = channelData.items || [];
    }
    const channelMap = new Map(channels.map(ch => [ch.id, ch]));
    return videos.map(v => {
      const sn = v.snippet || {}, st = v.statistics || {}, channel = channelMap.get(sn.channelId) || {};
      const cst = channel.statistics || {}, csn = channel.snippet || {};
      const channelCreated = csn.publishedAt ? new Date(csn.publishedAt).getTime() : 0;
      const channelAgeDays = channelCreated ? Math.max(0, (Date.now() - channelCreated) / 86400000) : 999999;
      return {
        videoId: v.id, title: sn.title || 'Untitled video', description: sn.description || '',
        channelId: sn.channelId || '', channelTitle: sn.channelTitle || csn.title || 'Unknown channel',
        publishedAt: sn.publishedAt || new Date().toISOString(),
        thumbnail: (sn.thumbnails && (sn.thumbnails.maxres || sn.thumbnails.high || sn.thumbnails.medium || sn.thumbnails.default) || {}).url || '',
        views: number(st.viewCount), likes: st.likeCount == null ? null : number(st.likeCount),
        comments: st.commentCount == null ? null : number(st.commentCount),
        subscribers: cst.hiddenSubscriberCount ? 0 : number(cst.subscriberCount),
        subscriberCountHidden: Boolean(cst.hiddenSubscriberCount), channelVideoCount: number(cst.videoCount),
        channelTotalViews: number(cst.viewCount), channelAgeDays: channelAgeDays,
        channelCreatedAt: csn.publishedAt || null, duration: formatDuration((v.contentDetails || {}).duration),
        defaultLanguage: sn.defaultLanguage || sn.defaultAudioLanguage || null,
        url: 'https://www.youtube.com/watch?v=' + encodeURIComponent(v.id)
      };
    });
  }


  function localDayKey() {
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  }
  function dailyCacheKey() {
    return DAILY_STORE + localDayKey() + ':' + $('language').value + ':' + ($('region').value || 'world');
  }
  function renderTodayResults() {
    const sorted = todayVideos.slice().sort((a, b) =>
      b.score - a.score || b.lifetimeVph - a.lifetimeVph || b.views - a.views
    );
    if (!sorted.length) {
      $('todayResults').innerHTML = '<div class="empty-state"><div class="empty-icon">◷</div><h3>No standout uploads found</h3><p>Try a different language or market, then refresh today’s picks.</p></div>';
      return;
    }
    $('todayResults').innerHTML = sorted.slice(0, 40).map(renderCard).join('');
    $('todayResults').querySelectorAll('[data-analyze]').forEach(button =>
      button.addEventListener('click', () => analyzeVideo(button.dataset.analyze))
    );
    $('todayResults').querySelectorAll('[data-channel]').forEach(button =>
      button.addEventListener('click', () => analyzeChannel(button.dataset.channel))
    );
  }
  function showDailyCache(cache) {
    todayVideos = Array.isArray(cache.videos) ? cache.videos.map(decorateVideo) : [];
    renderTodayResults();
    $('todayUpdatedAt').textContent = 'UPDATED ' + new Date(cache.fetchedAt).toLocaleString();
    $('todaySummary').textContent = 'Showing ' + todayVideos.length + ' standout public uploads from the last 24 hours · ' +
      ($('region').value || 'Worldwide') + ' · ' + $('language').value.toUpperCase() + '. Daily results are cached on this browser.';
  }
  async function runDailyTrend(force) {
    if (!getKey()) return;
    const cacheKey = dailyCacheKey();
    dailyScope = cacheKey;
    if (!force) {
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if (cached && Array.isArray(cached.videos)) {
          showDailyCache(cached);
          return;
        }
      } catch { /* An unreadable local cache is replaced by a fresh scan. */ }
    }
    const button = $('refreshDailyButton');
    button.disabled = true;
    button.textContent = 'UPDATING DAILY PICKS…';
    $('todayUpdatedAt').textContent = 'SCANNING PUBLIC UPLOADS';
    $('todaySummary').textContent = 'Finding high-view videos published in the last 24 hours, then comparing performance with channel size and engagement…';
    try {
      const language = $('language').value;
      const languages = language === 'both' ? ['ar', 'en'] : [language];
      const region = $('region').value;
      const publishedAfter = new Date(Date.now() - 24 * 3600000).toISOString();
      const responses = await Promise.all(languages.map(lang => api('search', {
        part: 'snippet', type: 'video', order: 'viewCount', maxResults: 25,
        publishedAfter, relevanceLanguage: lang, regionCode: region || undefined,
        safeSearch: 'none'
      })));
      const items = responses.flatMap(data => data.items || []);
      const unique = Array.from(new Map(items
        .filter(item => item.id && item.id.videoId)
        .map(item => [item.id.videoId, item])).values());
      const videos = await enrichVideos(unique);
      const freshVideos = videos.filter(video => {
        const age = Date.now() - new Date(video.publishedAt).getTime();
        return Number.isFinite(age) && age >= 0 && age <= 24 * 3600000;
      });
      freshVideos.forEach(recordSnapshot);
      freshVideos.forEach(decorateVideo);
      todayVideos = freshVideos.sort((a, b) =>
        b.score - a.score || b.lifetimeVph - a.lifetimeVph || b.views - a.views
      ).slice(0, 40);
      const cache = { fetchedAt: Date.now(), videos: todayVideos };
      localStorage.setItem(cacheKey, JSON.stringify(cache));
      showDailyCache(cache);
      toast('Daily trend pulse updated — ' + todayVideos.length + ' videos ranked.');
    } catch (error) {
      $('todayUpdatedAt').textContent = 'DAILY SCAN FAILED';
      $('todaySummary').textContent = error.message;
      $('todayResults').innerHTML = '<div class="empty-state"><div class="empty-icon">!</div><h3>Daily trend scan unavailable</h3><p>' + escapeHtml(error.message) + '</p></div>';
    } finally {
      button.disabled = false;
      button.textContent = "REFRESH TODAY'S PICKS";
    }
  }
  function refreshDailyForNewDayOrScope() {
    if (!getKey()) return;
    const nextScope = dailyCacheKey();
    if (nextScope !== dailyScope) runDailyTrend(false);
  }

  function setConfigState() {
    const ready = Boolean(getKey());
    $('configTitle').textContent = ready ? 'YouTube API key saved on this device' : 'YouTube API key required';
    $('configText').textContent = ready ? 'Browser key present. Requests go directly to Google and are restricted by your key settings.' : 'Add a browser-restricted YouTube Data API v3 key to start searching.';
    $('configStrip').style.borderColor = ready ? '#28605d' : '#295064';
    $('configStrip').style.background = ready ? '#102923' : '#112432';
    $('openSettings').textContent = ready ? 'MANAGE API KEY' : 'CONNECT YOUTUBE';
  }

  function renderCard(video) {
    const scoreClass = video.score >= 75 ? 'score-badge hot' : 'score-badge';
    const channelSize = video.subscribers ? formatNumber(video.subscribers) + ' subs' : 'Subs hidden';
    const vphText = video.observedVph == null ? formatNumber(video.lifetimeVph) + '/h avg*' :
      formatNumber(video.observedVph) + '/h Δ';
    const signals = [];
    if (video.firstUpload) signals.push('<span class="signal gold">FIRST PUBLIC VIDEO</span>');
    else if (video.newChannel) signals.push('<span class="signal gold">NEW CHANNEL</span>');
    else if (video.lowUploadCount) signals.push('<span class="signal gold">LOW UPLOAD COUNT</span>');
    if (video.viewsPerSub != null && video.viewsPerSub >= 5) signals.push('<span class="signal cyan">' + escapeHtml(video.viewsPerSub.toFixed(1)) + '× SUBS</span>');
    if (video.observedVph != null) signals.push('<span class="signal cyan">MEASURED GROWTH</span>');
    const title = escapeHtml(video.title);
    const channel = escapeHtml(video.channelTitle);
    const image = escapeHtml(video.thumbnail || '');
    return '<article class="video-card" data-id="' + escapeHtml(video.videoId) + '">' +
      '<div class="thumb-wrap"><img loading="lazy" src="' + image + '" alt="" onerror="this.style.display=\'none\'"><span class="' + scoreClass + '">' + video.score + ' / 100</span></div>' +
      '<div class="card-body"><a class="card-title" href="' + escapeHtml(video.url) + '" target="_blank" rel="noopener">' + title + '</a>' +
      '<button class="channel-link" data-channel="' + escapeHtml(video.channelId) + '">' + channel + '</button>' +
      '<div class="metric-line"><span>' + formatNumber(video.views) + ' views</span><span>' + channelSize + '</span><span>' + formatAge(video.publishedAt) + '</span></div>' +
      '<div class="metric-line"><span>' + vphText + '</span><span>' + (video.viewsPerSub == null ? 'No public sub ratio' : video.viewsPerSub.toFixed(2) + ' views/sub') + '</span><span>' + escapeHtml(video.duration) + '</span></div>' +
      '<div class="signal-line">' + signals.join('') + '<button class="analyze-btn" data-analyze="' + escapeHtml(video.videoId) + '">ANALYZE ↗</button></div></div></article>';
  }

  function sortVideos(videos) {
    const mode = $('sort').value;
    return videos.slice().sort((a, b) => {
      if (mode === 'views') return b.views - a.views;
      if (mode === 'vph') return (b.observedVph == null ? b.lifetimeVph : b.observedVph) - (a.observedVph == null ? a.lifetimeVph : a.observedVph);
      if (mode === 'published') return new Date(b.publishedAt) - new Date(a.publishedAt);
      if (mode === 'ratio') return number(b.viewsPerSub) - number(a.viewsPerSub);
      return b.score - a.score;
    });
  }

  function renderResults() {
    const sorted = sortVideos(currentVideos);
    $('resultCount').textContent = currentVideos.length.toString();
    $('breakoutCount').textContent = currentVideos.filter(v => v.score >= 70).length.toString();
    if (!sorted.length) {
      $('results').innerHTML = '<div class="empty-state"><div class="empty-icon">⌕</div><h3>No matching public videos</h3><p>Try a broader keyword or a longer upload-age window.</p></div>';
      return;
    }
    $('results').innerHTML = sorted.map(renderCard).join('');
    document.querySelectorAll('[data-analyze]').forEach(button => button.addEventListener('click', () => analyzeVideo(button.dataset.analyze)));
    document.querySelectorAll('[data-channel]').forEach(button => button.addEventListener('click', () => analyzeChannel(button.dataset.channel)));
  }

  function languageQueries(language, q, niche) {
    const terms = NICHE_TERMS[niche] || NICHE_TERMS.all;
    if (q.trim()) return language === 'both' ? [{ lang: 'ar', q: q.trim() }, { lang: 'en', q: q.trim() }] : [{ lang: language, q: q.trim() }];
    if (language === 'both') return [{ lang: 'ar', q: terms.ar }, { lang: 'en', q: terms.en }];
    return [{ lang: language, q: terms[language] }];
  }

  async function runSearch() {
    const button = $('searchButton');
    button.disabled = true;
    button.innerHTML = '<span class="loader"></span> SCANNING';
    setStatus('QUERYING YOUTUBE');
    $('resultSummary').textContent = 'Searching public videos and fetching channel/video details…';
    try {
      const language = $('language').value;
      const queries = languageQueries(language, $('query').value, $('niche').value);
      const ageHours = number($('age').value);
      const publishedAfter = new Date(Date.now() - ageHours * 3600000).toISOString();
      const region = $('region').value;
      const perLanguage = number($('limit').value);
      const searchResponses = await Promise.all(queries.map(entry => api('search', {
        part: 'snippet', type: 'video', q: entry.q, order: $('order').value,
        maxResults: perLanguage, publishedAfter: publishedAfter,
        relevanceLanguage: entry.lang, regionCode: region || undefined, safeSearch: 'none'
      })));
      const items = searchResponses.flatMap(data => data.items || []);
      const unique = Array.from(new Map(items.map(item => [item.id && item.id.videoId, item])).values()).filter(item => item.id && item.id.videoId);
      const videos = await enrichVideos(unique);
      videos.forEach(recordSnapshot);
      videos.forEach(decorateVideo);
      currentVideos = videos;
      $('resultSummary').textContent = 'Found ' + videos.length + ' videos across ' + queries.map(q => q.lang.toUpperCase()).join(' + ') +
        '. Score is a discovery heuristic; measured growth appears after repeat scans on this device.';
      renderResults();
      setStatus('SCAN COMPLETE · ' + queries.length + ' SEARCH REQUEST' + (queries.length > 1 ? 'S' : ''));
      toast('Scan complete — ' + videos.length + ' videos ranked.');
    } catch (error) {
      setStatus('SCAN FAILED');
      $('resultSummary').textContent = error.message;
      $('results').innerHTML = '<div class="empty-state"><div class="empty-icon">!</div><h3>Scan could not complete</h3><p>' + escapeHtml(error.message) + '</p></div>';
    } finally {
      button.disabled = false;
      button.innerHTML = '<span>⌕</span> SCAN YOUTUBE';
    }
  }

  async function fetchChannelRecent(channelId, excludeId) {
    const search = await api('search', { part: 'snippet', type: 'video', channelId: channelId, order: 'date', maxResults: 12 });
    const ids = (search.items || []).map(item => item.id && item.id.videoId).filter(id => id && id !== excludeId);
    if (!ids.length) return [];
    const details = await api('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(','), maxResults: ids.length });
    return (details.items || []).map(item => ({
      id: item.id, title: item.snippet && item.snippet.title || '',
      publishedAt: item.snippet && item.snippet.publishedAt || '',
      views: number(item.statistics && item.statistics.viewCount),
      ageHours: Math.max(0.25, (Date.now() - new Date(item.snippet.publishedAt).getTime()) / 3600000),
      url: 'https://www.youtube.com/watch?v=' + encodeURIComponent(item.id),
      thumbnail: ((item.snippet && item.snippet.thumbnails || {}).medium || {}).url || ''
    })).map(item => Object.assign(item, { lifetimeVph: item.views / item.ageHours }));
  }

  async function analyzeVideo(videoId) {
    $('detailModal').hidden = false;
    $('detailTitle').textContent = 'Loading video intelligence…';
    $('detailBody').innerHTML = '<div class="empty-state"><span class="loader"></span><p>Fetching video, channel and recent upload benchmark…</p></div>';
    try {
      let video = currentVideos.concat(todayVideos).find(item => item.videoId === videoId);
      if (!video) {
        const data = await api('videos', { part: 'snippet,statistics,contentDetails', id: videoId });
        if (!data.items || !data.items.length) throw new Error('Video is unavailable or not public.');
        const raw = data.items[0], sn = raw.snippet || {};
        const channelData = await api('channels', { part: 'snippet,statistics,contentDetails', id: sn.channelId });
        const c = (channelData.items || [])[0] || {};
        video = {
          videoId: raw.id, title: sn.title, description: sn.description, channelId: sn.channelId,
          channelTitle: sn.channelTitle, publishedAt: sn.publishedAt,
          thumbnail: ((sn.thumbnails || {}).maxres || (sn.thumbnails || {}).high || (sn.thumbnails || {}).medium || {}).url || '',
          views: number(raw.statistics && raw.statistics.viewCount), likes: number(raw.statistics && raw.statistics.likeCount),
          comments: number(raw.statistics && raw.statistics.commentCount), subscribers: number(c.statistics && c.statistics.subscriberCount),
          channelVideoCount: number(c.statistics && c.statistics.videoCount),
          channelCreatedAt: c.snippet && c.snippet.publishedAt,
          channelAgeDays: c.snippet && c.snippet.publishedAt ? (Date.now() - new Date(c.snippet.publishedAt).getTime()) / 86400000 : 999999,
          duration: formatDuration(raw.contentDetails && raw.contentDetails.duration),
          url: 'https://www.youtube.com/watch?v=' + encodeURIComponent(raw.id)
        };
        video = decorateVideo(video);
      }
      const channelData = await api('channels', { part: 'snippet,statistics,contentDetails', id: video.channelId });
      const channel = (channelData.items || [])[0] || {};
      const recent = await fetchChannelRecent(video.channelId, videoId);
      const baseline = recent.length ? recent.map(item => item.lifetimeVph).sort((a, b) => a - b)[Math.floor(recent.length / 2)] : null;
      const targetVph = number(video.observedVph == null ? video.lifetimeVph : video.observedVph);
      const relative = baseline && baseline > 0 ? targetVph / baseline : null;
      video.baselineMedianVph = baseline;
      video.relativeToRecentMedian = relative;
      video.score = breakoutScore(video);
      renderVideoDetail(video, channel, recent);
    } catch (error) {
      $('detailTitle').textContent = 'Analysis unavailable';
      $('detailBody').innerHTML = '<div class="notice warning">' + escapeHtml(error.message) + '</div>';
    }
  }

  function renderVideoDetail(video, channel, recent) {
    const cst = channel.statistics || {}, csn = channel.snippet || {};
    $('detailTitle').textContent = video.title;
    const ratioText = video.relativeToRecentMedian == null ? 'Not enough recent uploads for comparison' :
      video.relativeToRecentMedian.toFixed(1) + '× the median lifetime views/hour of ' + recent.length + ' recent uploads';
    const vphText = video.observedVph == null ? formatNumber(video.lifetimeVph) + ' lifetime-average views/hour*' :
      formatNumber(video.observedVph) + ' observed views/hour across ' + video.snapshotDeltaHours.toFixed(1) + 'h';
    $('detailBody').innerHTML =
      '<div class="detail-hero"><img src="' + escapeHtml(video.thumbnail) + '" alt=""><div class="detail-meta"><h3>' + escapeHtml(video.title) + '</h3>' +
      '<p>Channel: ' + escapeHtml(video.channelTitle) + '</p><p>Published: ' + escapeHtml(new Date(video.publishedAt).toLocaleString()) + ' · ' + escapeHtml(video.duration) + '</p>' +
      '<p>Channel created: ' + (csn.publishedAt ? escapeHtml(new Date(csn.publishedAt).toLocaleDateString()) : 'not public') + '</p>' +
      '<p>Latest-upload benchmark: ' + escapeHtml(ratioText) + '</p><p><a class="feature-link" href="' + escapeHtml(video.url) + '" target="_blank" rel="noopener">Open original YouTube video ↗</a></p></div></div>' +
      '<div class="detail-metrics"><div><b>' + formatNumber(video.views) + '</b><span>VIDEO VIEWS</span></div><div><b>' + formatNumber(cst.subscriberCount) + '</b><span>SUBSCRIBERS</span></div><div><b>' + formatNumber(video.likes) + '</b><span>LIKES</span></div><div><b>' + video.score + '/100</b><span>BREAKOUT SCORE</span></div></div>' +
      '<div class="notice">' + escapeHtml(vphText) + '. Score is a heuristic, not YouTube analytics. CTR, retention, impressions and traffic sources are private channel analytics.</div>' +
      '<h3>Recent channel uploads</h3><div class="recent-list">' + recent.slice(0, 8).map(item =>
        '<div class="asset-row"><div><b>' + escapeHtml(item.title) + '</b><small>' + formatNumber(item.views) + ' views · ' + formatNumber(item.lifetimeVph) + ' lifetime avg / hour · ' + formatAge(item.publishedAt) + '</small></div><a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener">OPEN ↗</a></div>'
      ).join('') + '</div>' +
      '<div class="report-inputs"><label>TRANSCRIPT / SCRIPT (PASTE IF AVAILABLE)<textarea id="analysisTranscript" placeholder="Paste captions or the script here. YouTube’s public API does not provide arbitrary video transcripts."></textarea></label>' +
      '<label>FRAME NOTES / VISUAL STYLE (OPTIONAL)<textarea id="analysisFrames" placeholder="Paste notes or describe uploaded screenshots: camera, edits, graphics, pacing, colors…"></textarea></label></div>' +
      '<div class="detail-actions"><button class="button button-primary" id="copyVideoPacket">COPY CLAUDE ANALYSIS PACKET</button><button class="button button-ghost" id="copyVideoLink">COPY VIDEO LINK</button></div>' +
      '<div class="notice">Claude can receive the video metadata, thumbnail and channel benchmark. For frame-by-frame visual analysis, attach representative screenshots or a permitted source clip in your Claude conversation.</div>';
    $('copyVideoPacket').addEventListener('click', () => copyVideoPacket(video, channel, recent));
    $('copyVideoLink').addEventListener('click', () => copyText(video.url, 'Video link copied.'));
  }

  function channelStatsPacket(channel) {
    const sn = channel.snippet || {}, st = channel.statistics || {};
    return {
      channel_id: channel.id, title: sn.title, description: sn.description,
      custom_url: sn.customUrl, created_at: sn.publishedAt,
      subscribers: st.hiddenSubscriberCount ? null : number(st.subscriberCount),
      subscriber_count_hidden: Boolean(st.hiddenSubscriberCount),
      total_views: number(st.viewCount), public_video_count: number(st.videoCount),
      country: sn.country || null, thumbnails: sn.thumbnails || null
    };
  }

  function copyVideoPacket(video, channel, recent) {
    const transcript = $('analysisTranscript').value.trim();
    const frameNotes = $('analysisFrames').value.trim();
    const packet = {
      task: 'Analyze this public YouTube video for breakout factors. Do not invent private CTR, retention, traffic sources, or unavailable transcript/frame content.',
      video: {
        id: video.videoId, title: video.title, description: video.description,
        url: video.url, published_at: video.publishedAt, duration: video.duration,
        views: video.views, likes: video.likes, comments: video.comments,
        thumbnail_url: video.thumbnail, lifetime_average_views_per_hour: video.lifetimeVph,
        measured_views_per_hour_between_local_snapshots: video.observedVph,
        breakout_score_heuristic: video.score,
        views_to_subscribers_ratio: video.viewsPerSub,
        relative_to_recent_channel_median: video.relativeToRecentMedian
      },
      channel: channelStatsPacket(channel),
      latest_other_uploads: recent.map(item => ({ title: item.title, url: item.url, views: item.views, lifetime_average_views_per_hour: item.lifetimeVph, published_at: item.publishedAt })),
      user_supplied_transcript: transcript || null,
      user_supplied_frame_notes: frameNotes || null,
      analysis_request: [
        'Explain why this video may be outperforming the channel.',
        'Separate observed facts from hypotheses.',
        'Analyze the hook, premise, title/thumbnail promise, narrative structure, pacing and visual style only where evidence exists.',
        'Identify reusable patterns without copying the creator.',
        'Propose three original video concepts for a new channel in Arabic and English.',
        'State what additional frames or transcript evidence would improve the analysis.'
      ]
    };
    copyText(JSON.stringify(packet, null, 2), 'Claude analysis packet copied.');
  }

  function copyText(value, message) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(() => toast(message)).catch(() => fallbackCopy(value, message));
    } else fallbackCopy(value, message);
  }
  function fallbackCopy(value, message) {
    const field = document.createElement('textarea');
    field.value = value; document.body.appendChild(field); field.select();
    try { document.execCommand('copy'); toast(message); } catch { toast('Copy unavailable in this browser.'); }
    field.remove();
  }

  async function analyzeChannel(channelId) {
    $('detailModal').hidden = false;
    $('detailTitle').textContent = 'Loading channel intelligence…';
    $('detailBody').innerHTML = '<div class="empty-state"><span class="loader"></span><p>Fetching public channel statistics and recent uploads…</p></div>';
    try {
      const data = await api('channels', { part: 'snippet,statistics,contentDetails', id: channelId });
      const channel = (data.items || [])[0];
      if (!channel) throw new Error('Channel is unavailable or not public.');
      const recent = await fetchChannelRecent(channelId, '');
      const median = recent.length ? recent.map(v => v.lifetimeVph).sort((a, b) => a - b)[Math.floor(recent.length / 2)] : 0;
      const ranked = recent.map(v => Object.assign(v, { multiple: median > 0 ? v.lifetimeVph / median : null }))
        .sort((a, b) => number(b.multiple) - number(a.multiple));
      const packet = { task: 'Analyze this YouTube channel for its content strategy and outlier uploads. Distinguish facts from hypotheses.', channel: channelStatsPacket(channel),
        recent_uploads: recent, median_lifetime_average_views_per_hour: median,
        instructions: 'Look for repeatable outliers, topic clusters, title framing, publishing cadence and format changes. Do not infer private channel analytics.' };
      currentChannel = packet;
      const stats = channel.statistics || {}, sn = channel.snippet || {};
      $('detailTitle').textContent = sn.title || 'Channel analysis';
      $('detailBody').innerHTML = '<div class="detail-hero"><img src="' + escapeHtml(((sn.thumbnails || {}).high || (sn.thumbnails || {}).medium || {}).url || '') + '" alt=""><div class="detail-meta"><h3>' + escapeHtml(sn.title || 'Unknown channel') + '</h3><p>' + escapeHtml(sn.customUrl || '') + '</p><p>Created: ' + (sn.publishedAt ? escapeHtml(new Date(sn.publishedAt).toLocaleDateString()) : 'unknown') + '</p><p>' + escapeHtml(sn.description || '').slice(0, 550) + '</p></div></div>' +
        '<div class="detail-metrics"><div><b>' + formatNumber(stats.subscriberCount) + '</b><span>SUBSCRIBERS' + (stats.hiddenSubscriberCount ? ' HIDDEN' : '') + '</span></div><div><b>' + formatNumber(stats.viewCount) + '</b><span>CHANNEL VIEWS</span></div><div><b>' + formatNumber(stats.videoCount) + '</b><span>PUBLIC VIDEOS</span></div><div><b>' + recent.length + '</b><span>RECENT UPLOADS SAMPLED</span></div></div>' +
        '<h3>Recent uploads and outliers</h3><div class="recent-list">' + ranked.map(v => '<div class="asset-row"><div><b>' + escapeHtml(v.title) + '</b><small>' + formatNumber(v.views) + ' views · ' + formatNumber(v.lifetimeVph) + ' lifetime avg / hour · ' + formatAge(v.publishedAt) + '</small></div><a href="' + escapeHtml(v.url) + '" target="_blank" rel="noopener">OPEN ↗</a></div>').join('') + '</div>' +
        '<div class="detail-actions"><button class="button button-primary" id="copyChannelPacket">COPY CLAUDE CHANNEL PACKET</button></div>' +
        '<div class="notice">Public channel statistics only. YouTube Studio-only analytics such as impressions, CTR, audience retention and traffic sources require channel-owner OAuth authorization.</div>';
      $('copyChannelPacket').addEventListener('click', () => copyText(JSON.stringify(packet, null, 2), 'Claude channel packet copied.'));
    } catch (error) {
      $('detailTitle').textContent = 'Channel analysis unavailable';
      $('detailBody').innerHTML = '<div class="notice warning">' + escapeHtml(error.message) + '</div>';
    }
  }

  $('searchButton').addEventListener('click', runSearch);
  $('refreshDailyButton').addEventListener('click', () => runDailyTrend(true));
  $('language').addEventListener('change', () => runDailyTrend(false));
  $('region').addEventListener('change', () => runDailyTrend(false));
  $('query').addEventListener('keydown', e => { if (e.key === 'Enter') runSearch(); });
  $('sort').addEventListener('change', renderResults);
  $('openSettings').addEventListener('click', () => {
    $('apiKey').value = getKey();
    $('settingsModal').hidden = false;
  });
  $('saveKey').addEventListener('click', () => {
    const value = $('apiKey').value.trim();
    if (value.length < 20) return toast('That does not look like a Google API key.');
    localStorage.setItem(KEY_STORE, value);
    $('settingsModal').hidden = true;
    setConfigState();
    toast('API key saved on this browser.');
    runDailyTrend(false);
  });
  $('clearKey').addEventListener('click', () => {
    localStorage.removeItem(KEY_STORE);
    $('apiKey').value = '';
    setConfigState();
    toast('Browser API key cleared.');
  });
  document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => {
    $(button.dataset.close).hidden = true;
  }));
  document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.addEventListener('click', event => {
    if (event.target === backdrop) backdrop.hidden = true;
  }));

  setConfigState();
  $('trackedCount').textContent = Object.keys(loadHistory()).length.toString();
  if (!getKey()) {
    $('settingsModal').hidden = false;
  } else {
    runDailyTrend(false);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshDailyForNewDayOrScope();
  });
  setInterval(refreshDailyForNewDayOrScope, 60000);
})();