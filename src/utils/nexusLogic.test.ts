import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CATEGORIES,
  NEWS_CATEGORIES,
  OFFICIAL_POST_TAGS,
  slugifyCategory,
  sanitizeChatText,
  isValidExternalHttpUrl,
  extractYoutubeChannelInput,
  hashUrl,
  deduplicateNewsItems,
  isMessageRecent,
  canSendChatMessage,
  validateEmail,
  validatePassword,
  decodeHtmlEntities,
  buildBibleGatewayChapterUrl,
  parseBibleGatewayAtomXml,
  detectImageMagicBytes,
} from './nexusLogic';

test('DEFAULT_CATEGORIES and NEWS_CATEGORIES include all required categories', () => {
  assert.deepEqual(
    DEFAULT_CATEGORIES.map((c) => c.name),
    ['TREINAMENTO', 'NUTRIÇÃO', 'MARKETING']
  );
  assert.equal(NEWS_CATEGORIES.length, 9);
  assert.ok(NEWS_CATEGORIES.includes('Fisiculturismo'));
  assert.ok(NEWS_CATEGORIES.includes('Empreendedorismo fitness'));
  assert.ok(OFFICIAL_POST_TAGS.includes('Aviso Importante'));
});

test('slugifyCategory normalizes accents and produces Firestore-safe slugs', () => {
  assert.equal(slugifyCategory('MUSCULAÇÃO E TREINAMENTO'), 'musculacao-e-treinamento');
  assert.equal(slugifyCategory('Saúde & Bem-Estar!'), 'saude-bem-estar');
  assert.match(slugifyCategory('Educação Física 2026'), /^[a-z0-9_-]+$/);
});

test('sanitizeChatText removes control characters, collapses spacing, and enforces 500-char limit', () => {
  const dirty = '  Treino\u0000 de   peito\n\n\n\nhoje! \u200B ';
  assert.equal(sanitizeChatText(dirty), 'Treino de peito\n\nhoje!');
  const longText = 'a'.repeat(700);
  assert.equal(sanitizeChatText(longText).length, 500);
});

test('isValidExternalHttpUrl rejects javascript: and data: URLs', () => {
  assert.equal(isValidExternalHttpUrl('https://g1.globo.com/saude/noticia.html'), true);
  assert.equal(isValidExternalHttpUrl('http://cnnbrasil.com.br/esportes/'), true);
  assert.equal(isValidExternalHttpUrl('javascript:alert(1)'), false);
  assert.equal(isValidExternalHttpUrl('data:text/html,<script>'), false);
  assert.equal(isValidExternalHttpUrl('not a url'), false);
});

test('extractYoutubeChannelInput handles channel IDs, handles, and full URLs', () => {
  assert.deepEqual(extractYoutubeChannelInput('UC_x5XG1OV2P6uZZ5FSM9Ttw'), {
    type: 'channelId',
    value: 'UC_x5XG1OV2P6uZZ5FSM9Ttw',
  });
  assert.deepEqual(extractYoutubeChannelInput('@NexusFitOficial'), {
    type: 'handle',
    value: '@NexusFitOficial',
  });
  assert.deepEqual(
    extractYoutubeChannelInput('https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw'),
    {
      type: 'channelId',
      value: 'UC_x5XG1OV2P6uZZ5FSM9Ttw',
    }
  );
  assert.deepEqual(extractYoutubeChannelInput('https://www.youtube.com/@cbum'), {
    type: 'handle',
    value: '@cbum',
  });
  assert.equal(extractYoutubeChannelInput('invalid').type, 'invalid');
});

test('deduplicateNewsItems removes hash/title duplicates, sorts newest first, and caps at 10', () => {
  const existing = [
    {
      urlHash: hashUrl('https://g1.globo.com/1'),
      title: 'Creatina melhora força',
      publishedAt: '2026-12-01T10:00:00Z',
    },
    {
      urlHash: hashUrl('https://g1.globo.com/2'),
      title: 'Treino de hipertrofia',
      publishedAt: '2026-12-02T10:00:00Z',
    },
  ];
  const incoming = [
    {
      urlHash: hashUrl('https://g1.globo.com/1'),
      title: 'Creatina melhora força',
      publishedAt: '2026-12-01T10:00:00Z',
    },
    {
      urlHash: hashUrl('https://cnnbrasil.com.br/9'),
      title: 'Creatina melhora força!',
      publishedAt: '2026-12-05T10:00:00Z',
    },
    {
      urlHash: hashUrl('https://cnnbrasil.com.br/3'),
      title: 'Mr Olympia Brasil 2026',
      publishedAt: '2026-12-04T12:00:00Z',
    },
  ];

  const merged = deduplicateNewsItems(existing, incoming, 10);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].title, 'Creatina melhora força!');
  assert.equal(merged[1].title, 'Mr Olympia Brasil 2026');
  assert.equal(merged[2].title, 'Treino de hipertrofia');
});

test('isMessageRecent and canSendChatMessage enforce time windows accurately', () => {
  const now = 1_700_000_000_000;
  assert.equal(isMessageRecent(now - 30_000, now), true);
  assert.equal(isMessageRecent(now - 180_000, now), false);

  assert.deepEqual(canSendChatMessage(null, now), { allowed: true, waitSeconds: 0 });
  assert.deepEqual(canSendChatMessage(now - 1500, now, 4000), {
    allowed: false,
    waitSeconds: 3,
  });
  assert.deepEqual(canSendChatMessage(now - 4500, now, 4000), {
    allowed: true,
    waitSeconds: 0,
  });
});

test('validateEmail and validatePassword reject invalid credentials', () => {
  assert.equal(validateEmail('atleta@nexusfit.com.br'), true);
  assert.equal(validateEmail('invalid-email'), false);
  assert.equal(validatePassword('12345').valid, false);
  assert.equal(validatePassword('NexusFit2026!').valid, true);
});

test('parseBibleGatewayAtomXml decodes Portuguese entities and builds full chapter URL', () => {
  const sampleXml = `<?xml version="1.0" encoding="utf-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <title>Marcos 13:35</title>
      <link href="https://www.biblegateway.com/passage/?search=Mark%2013%3A35&amp;version=NVI-PT"/>
      <id>tag:biblegateway.com,2026-12-05:NVI-PT</id>
      <updated>2026-12-05T00:00:00Z</updated>
      <content type="html"><![CDATA[&ldquo;Portanto, vigiem, porque voc&#234;s n&#227;o sabem.&rdquo;]]></content>
    </entry>
  </feed>`;

  const parsed = parseBibleGatewayAtomXml(sampleXml);
  assert.ok(parsed);
  assert.equal(parsed.reference, 'Marcos 13:35');
  assert.equal(parsed.text, '“Portanto, vigiem, porque vocês não sabem.”');
  assert.equal(parsed.translation, 'NVI-PT');
  assert.equal(parsed.date, '2026-12-05');
  assert.equal(
    parsed.chapterUrl,
    'https://www.biblegateway.com/passage/?search=Mark%2013&version=NVI-PT'
  );
  assert.equal(
    buildBibleGatewayChapterUrl(
      'https://www.biblegateway.com/passage/?search=John%203%3A16',
      'John 3:16',
      'NIV'
    ),
    'https://www.biblegateway.com/passage/?search=John%203&version=NIV'
  );
  assert.equal(decodeHtmlEntities('A&amp;B &#231;'), 'A&B ç');
});

test('detectImageMagicBytes validates real image signatures and rejects SVG/script payloads', () => {
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3, 4, 5, 6, 7]);
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const svgSpoof = new TextEncoder().encode('<svg onload="alert(1)"></svg>');

  assert.deepEqual(detectImageMagicBytes(jpegBytes), {
    valid: true,
    ext: 'jpg',
    mime: 'image/jpeg',
  });
  assert.deepEqual(detectImageMagicBytes(pngBytes), {
    valid: true,
    ext: 'png',
    mime: 'image/png',
  });
  assert.equal(detectImageMagicBytes(svgSpoof).valid, false);
});

import {
  CENTRAL_AREAS_META,
  CENTRAL_AREA_LEADS,
  MARKETING_TOPICS,
  resolveUserCentralLeadArea,
  canManageCentralArea,
  isValidGoogleMeetUrl,
  computeEvolutionDelta,
} from './nexusLogic';

test('CENTRAL_AREAS_META and CENTRAL_AREA_LEADS map each designated specialist email correctly', () => {
  assert.equal(CENTRAL_AREAS_META.length, 3);
  assert.equal(CENTRAL_AREA_LEADS.treinamento, 'wsoaresdeoliveira18@gmail.com');
  assert.equal(CENTRAL_AREA_LEADS.nutricao, 'douglaseduardo104@gmail.com');
  assert.equal(CENTRAL_AREA_LEADS.marketing, 'matheusharry201@gmail.com');
  assert.equal(MARKETING_TOPICS.length, 8);
});

test('resolveUserCentralLeadArea and canManageCentralArea enforce verified email & per-area isolation', () => {
  assert.equal(resolveUserCentralLeadArea('wsoaresdeoliveira18@gmail.com', false), null);
  assert.equal(
    resolveUserCentralLeadArea('WSOARESDEOLIVEIRA18@gmail.com', true),
    'treinamento'
  );
  assert.equal(
    resolveUserCentralLeadArea('douglaseduardo104@gmail.com', true),
    'nutricao'
  );
  assert.equal(
    resolveUserCentralLeadArea('matheusharry201@gmail.com', true),
    'marketing'
  );

  // Treinamento lead manages ONLY treinamento
  assert.equal(
    canManageCentralArea('wsoaresdeoliveira18@gmail.com', true, false, 'treinamento'),
    true
  );
  assert.equal(
    canManageCentralArea('wsoaresdeoliveira18@gmail.com', true, false, 'nutricao'),
    false
  );
  assert.equal(
    canManageCentralArea('wsoaresdeoliveira18@gmail.com', true, false, 'marketing'),
    false
  );

  // Main admin manages all 3 areas
  assert.equal(
    canManageCentralArea('nexusfitnessbr@gmail.com', true, true, 'treinamento'),
    true
  );
  assert.equal(
    canManageCentralArea('nexusfitnessbr@gmail.com', true, true, 'nutricao'),
    true
  );
  assert.equal(
    canManageCentralArea('nexusfitnessbr@gmail.com', true, true, 'marketing'),
    true
  );
});

test('isValidGoogleMeetUrl validates real meet.google.com URLs and rejects unsafe schemes', () => {
  assert.equal(isValidGoogleMeetUrl(''), true);
  assert.equal(isValidGoogleMeetUrl('https://meet.google.com/abc-defg-hij'), true);
  assert.equal(isValidGoogleMeetUrl('http://meet.google.com/abc-defg-hij'), false);
  assert.equal(isValidGoogleMeetUrl('https://evil.example.com/abc-defg-hij'), false);
  assert.equal(isValidGoogleMeetUrl('javascript:alert(1)'), false);
});

test('computeEvolutionDelta calculates exact metric differences and day span between periods', () => {
  const delta = computeEvolutionDelta(
    {
      recordedDate: '2026-10-01',
      weightKg: 84.5,
      bodyFatPct: 18.2,
      waistCm: 88.0,
      chestCm: 102.0,
      armCm: 38.0,
      thighCm: 59.5,
    },
    {
      recordedDate: '2026-12-01',
      weightKg: 81.2,
      bodyFatPct: 14.0,
      waistCm: 82.5,
      chestCm: 104.5,
      armCm: 39.2,
      thighCm: 60.5,
    }
  );

  assert.equal(delta.daysBetween, 61);
  assert.equal(delta.weightDiff, -3.3);
  assert.equal(delta.bodyFatDiff, -4.2);
  assert.equal(delta.waistDiff, -5.5);
  assert.equal(delta.chestDiff, 2.5);
  assert.equal(delta.armDiff, 1.2);
  assert.equal(delta.thighDiff, 1.0);
});

