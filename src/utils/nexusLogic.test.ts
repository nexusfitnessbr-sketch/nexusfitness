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

import {
  buildUserCategoriesSummary,
  classifyOrderOrSubscription,
  evaluateVipStatus,
  formatCurrencyBRL,
} from './nexusLogic';

test('evaluateVipStatus recognizes VIP with or without expiration and expires past VIP grants', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');

  // Active VIP without expiration date (permanent/vitalício until revoked)
  const noExpiry = evaluateVipStatus({ active: true, expiresAt: null, allAreas: true }, now);
  assert.equal(noExpiry.isVip, true);
  assert.equal(noExpiry.status, 'VIP');
  assert.deepEqual(noExpiry.coveredAreas, ['treinamento', 'nutricao', 'marketing']);

  // Active VIP with future expiration date and specific areas
  const futureVip = evaluateVipStatus(
    { active: true, expiresAt: '2027-01-15T00:00:00Z', allAreas: false, areas: ['treinamento', 'nutricao'] },
    now
  );
  assert.equal(futureVip.isVip, true);
  assert.equal(futureVip.status, 'VIP');
  assert.deepEqual(futureVip.coveredAreas, ['treinamento', 'nutricao']);

  // Expired VIP
  const expiredVip = evaluateVipStatus(
    { active: true, expiresAt: '2026-12-01T00:00:00Z', allAreas: true },
    now
  );
  assert.equal(expiredVip.isVip, false);
  assert.equal(expiredVip.status, 'Expirado');

  // Inactive / null record
  assert.equal(evaluateVipStatus(null, now).isVip, false);
  assert.equal(evaluateVipStatus({ active: false, expiresAt: null, allAreas: true }, now).status, 'Inativo');
});

test('classifyOrderOrSubscription computes status and billing accessType strictly without granting VIP', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');

  const activeSingle = classifyOrderOrSubscription(
    {
      id: 'ord-1',
      area: 'treinamento',
      productName: 'Consultoria Treinamento',
      billingType: 'PIX',
      status: 'PAID',
      amount: 197.5,
      createdAt: '2026-12-01T10:00:00Z',
      paidAt: '2026-12-01T10:05:00Z',
      expiresAt: '2027-01-01T10:05:00Z',
      source: 'supabase_order',
    },
    now
  );
  assert.equal(activeSingle.accessStatus, 'Ativo');
  assert.equal(activeSingle.accessType, 'Pagamento único');
  assert.equal(activeSingle.amountPaid, 197.5);

  const expiredSub = classifyOrderOrSubscription(
    {
      id: 'sub-1',
      area: 'nutricao',
      productName: 'Plano Nutricional Mensal',
      accessType: 'subscription',
      status: 'PAID',
      amount: 149.9,
      createdAt: '2026-10-01T10:00:00Z',
      paidAt: '2026-10-01T10:05:00Z',
      expiresAt: '2026-11-01T10:05:00Z',
      source: 'supabase_subscription',
    },
    now
  );
  assert.equal(expiredSub.accessStatus, 'Expirado');
  assert.equal(expiredSub.accessType, 'Assinatura');

  const pendingOrder = classifyOrderOrSubscription(
    {
      id: 'ord-2',
      area: 'marketing',
      billingType: 'CREDIT_CARD',
      status: 'PENDING',
      amount: 299,
      createdAt: '2026-12-08T11:00:00Z',
      source: 'supabase_order',
    },
    now
  );
  assert.equal(pendingOrder.accessStatus, 'Pendente');
  assert.equal(pendingOrder.accessType, 'Pagamento único');
});

test('buildUserCategoriesSummary never classifies regular active buyers as VIP and merges VIP/purchases cleanly', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const regularOrder = classifyOrderOrSubscription(
    {
      id: 'ord-reg',
      area: 'treinamento',
      productName: 'Ficha Pro',
      billingType: 'PIX',
      status: 'PAID',
      amount: 150,
      paidAt: '2026-12-01T10:00:00Z',
      source: 'supabase_order',
    },
    now
  );

  const noVipSummary = buildUserCategoriesSummary({
    payments: [regularOrder],
    vip: evaluateVipStatus(null, now),
    membershipFlags: { treinamento: true },
  });
  assert.equal(noVipSummary.length, 1);
  assert.equal(noVipSummary[0].status, 'Ativo');
  assert.equal(noVipSummary[0].area, 'treinamento');

  const partialVipSummary = buildUserCategoriesSummary({
    payments: [regularOrder],
    vip: evaluateVipStatus(
      { active: true, allAreas: false, areas: ['nutricao'], expiresAt: null },
      now
    ),
  });
  assert.equal(partialVipSummary.length, 2);
  assert.equal(partialVipSummary[0].area, 'treinamento');
  assert.equal(partialVipSummary[0].status, 'Ativo');
  assert.equal(partialVipSummary[1].area, 'nutricao');
  assert.equal(partialVipSummary[1].status, 'VIP');
  assert.match(formatCurrencyBRL(197.5), /197,50/);
  assert.equal(formatCurrencyBRL(null), 'Cortesia / VIP');
});

import {
  NEXUS_VIP_PLAN,
  buildInstallmentOptions,
  resolveEffectiveVipStatus,
  filterUsersByQuery,
  deduplicateRecipientUids,
  canUserViewDelivery,
} from './nexusLogic';

test('NEXUS_VIP_PLAN and buildInstallmentOptions offer R$ 300 in up to 12x installments', () => {
  assert.equal(NEXUS_VIP_PLAN.price, 300);
  assert.equal(NEXUS_VIP_PLAN.maxInstallments, 12);
  assert.equal(NEXUS_VIP_PLAN.area, 'vip');

  const opts = buildInstallmentOptions(NEXUS_VIP_PLAN.price, NEXUS_VIP_PLAN.maxInstallments);
  assert.equal(opts.length, 12);
  assert.equal(opts[0].count, 1);
  assert.equal(opts[0].perInstallment, 300);
  assert.equal(opts[11].count, 12);
  assert.equal(opts[11].perInstallment, 25);
  assert.match(opts[11].label, /12x de R\$\s?25,00/);
});

test('resolveEffectiveVipStatus grants full VIP for paid Nexus VIP order but never for ordinary category orders', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const ordinaryPaid = classifyOrderOrSubscription(
    {
      id: 'ord-trein',
      area: 'treinamento',
      productName: 'Treinamento Individual',
      billingType: 'PIX',
      status: 'PAID',
      amount: 199,
      paidAt: '2026-12-08T10:00:00Z',
    },
    now
  );
  const notVip = resolveEffectiveVipStatus({ payments: [ordinaryPaid], nowMs: now });
  assert.equal(notVip.isVip, false);
  assert.equal(notVip.status, 'Inativo');

  const vipPaid = classifyOrderOrSubscription(
    {
      id: 'ord-vip',
      area: 'vip',
      productName: NEXUS_VIP_PLAN.name,
      billingType: 'CREDIT_CARD',
      installmentCount: 12,
      status: 'PAID',
      amount: 300,
      paidAt: '2026-12-08T10:00:00Z',
    },
    now
  );
  assert.equal(vipPaid.accessStatus, 'VIP');
  assert.equal(vipPaid.accessType, 'Acesso VIP');
  assert.equal(vipPaid.installmentCount, 12);

  const yesVip = resolveEffectiveVipStatus({ payments: [ordinaryPaid, vipPaid], nowMs: now });
  assert.equal(yesVip.isVip, true);
  assert.equal(yesVip.status, 'VIP');
  assert.deepEqual(yesVip.coveredAreas, ['treinamento', 'nutricao', 'marketing']);
});

test('filterUsersByQuery, deduplicateRecipientUids, and canUserViewDelivery enforce personalized isolation', () => {
  const users = [
    { uid: 'u1', displayName: 'João Pereira', email: 'joao@fit.com' },
    { uid: 'u2', displayName: 'Maria Clara', email: 'maria@nexus.com' },
    { uid: 'u3', displayName: 'Carlos Eduardo', email: 'carlos@gym.com' },
  ];

  assert.equal(filterUsersByQuery(users, 'joao').length, 1);
  assert.equal(filterUsersByQuery(users, 'nexus.com')[0].uid, 'u2');
  assert.equal(filterUsersByQuery(users, '  ').length, 3);

  assert.deepEqual(
    deduplicateRecipientUids(['u1', ' u2 ', 'u1', 'invalid space', '', 'u3']),
    ['u1', 'u2', 'u3']
  );

  assert.equal(
    canUserViewDelivery({
      viewerUid: 'u1',
      recipientUid: 'u1',
      isAdmin: false,
      viewerLeadArea: null,
      deliveryArea: 'treinamento',
    }),
    true
  );
  assert.equal(
    canUserViewDelivery({
      viewerUid: 'u2',
      recipientUid: 'u1',
      isAdmin: false,
      viewerLeadArea: null,
      deliveryArea: 'treinamento',
    }),
    false
  );
  assert.equal(
    canUserViewDelivery({
      viewerUid: 'lead_nutri',
      recipientUid: 'u1',
      isAdmin: false,
      viewerLeadArea: 'nutricao',
      deliveryArea: 'treinamento',
    }),
    false
  );
  assert.equal(
    canUserViewDelivery({
      viewerUid: 'lead_trein',
      recipientUid: 'u1',
      isAdmin: false,
      viewerLeadArea: 'treinamento',
      deliveryArea: 'treinamento',
    }),
    true
  );
});

import {
  evaluateManualAccess,
  isNotificationVisibleToUser,
  pickBestPersonDisplayName,
  resolveCategoryMemberOrigins,
  resolveSafeFullName,
} from './nexusLogic';

test('evaluateManualAccess handles permanent, valid dated, expired, and revoked grants', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');

  assert.deepEqual(
    evaluateManualAccess({ active: true, expiresAt: null }, now),
    { isActive: true, status: 'Ativo', expiresAt: null }
  );
  assert.deepEqual(
    evaluateManualAccess({ active: true, expiresAt: '2026-12-31T23:59:59Z' }, now),
    { isActive: true, status: 'Ativo', expiresAt: '2026-12-31T23:59:59Z' }
  );
  assert.deepEqual(
    evaluateManualAccess({ active: true, expiresAt: '2026-12-01T00:00:00Z' }, now),
    { isActive: false, status: 'Expirado', expiresAt: '2026-12-01T00:00:00Z' }
  );
  assert.deepEqual(
    evaluateManualAccess({ active: false, expiresAt: '2026-12-31T23:59:59Z' }, now),
    { isActive: false, status: 'Revogado', expiresAt: '2026-12-31T23:59:59Z' }
  );
});

test('isNotificationVisibleToUser enforces general, active-category, VIP-all-categories, expired-category, and private isolation', () => {
  const generalNotif = { scope: 'general' as const, category: null, recipientUid: null };
  const treinoNotif = { scope: 'category' as const, category: 'treinamento' as const, recipientUid: null };
  const nutriNotif = { scope: 'category' as const, category: 'nutricao' as const, recipientUid: null };
  const mktNotif = { scope: 'category' as const, category: 'marketing' as const, recipientUid: null };
  const privateNotif = { scope: 'private' as const, category: 'treinamento' as const, recipientUid: 'user_a' };

  assert.equal(
    isNotificationVisibleToUser({ notification: generalNotif, activeCategories: ['treinamento'], isVip: false, viewerUid: 'user_a' }),
    true
  );
  assert.equal(
    isNotificationVisibleToUser({ notification: treinoNotif, activeCategories: ['treinamento'], isVip: false, viewerUid: 'user_a' }),
    true
  );
  assert.equal(
    isNotificationVisibleToUser({ notification: nutriNotif, activeCategories: ['treinamento'], isVip: false, viewerUid: 'user_a' }),
    false
  );

  assert.equal(
    isNotificationVisibleToUser({ notification: generalNotif, activeCategories: [], isVip: true, viewerUid: 'user_vip' }),
    true
  );
  assert.equal(
    isNotificationVisibleToUser({ notification: treinoNotif, activeCategories: [], isVip: true, viewerUid: 'user_vip' }),
    true
  );
  assert.equal(
    isNotificationVisibleToUser({ notification: nutriNotif, activeCategories: [], isVip: true, viewerUid: 'user_vip' }),
    true
  );
  assert.equal(
    isNotificationVisibleToUser({ notification: mktNotif, activeCategories: [], isVip: true, viewerUid: 'user_vip' }),
    true
  );

  assert.equal(
    isNotificationVisibleToUser({ notification: treinoNotif, activeCategories: [], isVip: false, viewerUid: 'user_expired' }),
    false
  );
  assert.equal(
    isNotificationVisibleToUser({ notification: generalNotif, activeCategories: [], isVip: false, viewerUid: 'user_expired' }),
    true
  );

  assert.equal(
    isNotificationVisibleToUser({ notification: privateNotif, activeCategories: ['treinamento'], isVip: true, viewerUid: 'user_b' }),
    false
  );
  assert.equal(
    isNotificationVisibleToUser({ notification: privateNotif, activeCategories: [], isVip: false, viewerUid: 'user_a' }),
    true
  );
});

test('resolveCategoryMemberOrigins & buildUserCategoriesSummary keep VIP, paid, and manual grants independent', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.deepEqual(
    resolveCategoryMemberOrigins({ paidActive: true, manualActive: false, vipActive: true }),
    { hasActiveAccess: true, origins: ['pagamento', 'vip'], primaryOrigin: 'pagamento' }
  );
  assert.deepEqual(
    resolveCategoryMemberOrigins({ paidActive: false, manualActive: true, vipActive: false }),
    { hasActiveAccess: true, origins: ['manual'], primaryOrigin: 'manual' }
  );

  const paidNutri = classifyOrderOrSubscription(
    {
      id: 'ord-1',
      area: 'nutricao',
      productName: 'Nutrição Completa',
      status: 'PAID',
      amount: 149,
      paidAt: '2026-12-01T10:00:00Z',
    },
    now
  );

  const summaryWithManualAndPaid = buildUserCategoriesSummary({
    payments: [paidNutri],
    vip: { isVip: false, status: 'Inativo', expiresAt: null, coveredAreas: [] },
    manualAccesses: [
      {
        category: 'treinamento',
        active: true,
        grantType: 'cortesia',
        expiresAt: '2026-12-20T00:00:00Z',
      },
      {
        category: 'marketing',
        active: true,
        grantType: 'parceria',
        expiresAt: '2026-12-02T00:00:00Z',
      },
    ],
    nowMs: now,
  });

  const trein = summaryWithManualAndPaid.find((c) => c.area === 'treinamento');
  const nutri = summaryWithManualAndPaid.find((c) => c.area === 'nutricao');
  const mkt = summaryWithManualAndPaid.find((c) => c.area === 'marketing');

  assert.equal(trein?.status, 'Ativo');
  assert.match(trein?.sourceLabel || '', /Acesso Manual.*Cortesia/);
  assert.equal(nutri?.status, 'Ativo');
  assert.equal(mkt?.status, 'Expirado');

  const withVip = buildUserCategoriesSummary({
    payments: [paidNutri],
    vip: { isVip: true, status: 'VIP', expiresAt: null, coveredAreas: ['treinamento', 'nutricao', 'marketing'] },
    manualAccesses: [
      {
        category: 'treinamento',
        active: true,
        grantType: 'cortesia',
        expiresAt: '2026-12-20T00:00:00Z',
      },
    ],
    nowMs: now,
  });
  assert.equal(withVip.find((c) => c.area === 'treinamento')?.sourceLabel, 'Acesso VIP + Acesso manual');
  assert.equal(withVip.find((c) => c.area === 'nutricao')?.sourceLabel, 'Acesso VIP + Compra ativa');

  assert.equal(canManageCentralArea('wsoaresdeoliveira18@gmail.com', true, false, 'treinamento'), true);
  assert.equal(canManageCentralArea('wsoaresdeoliveira18@gmail.com', true, false, 'nutricao'), false);
  assert.equal(canManageCentralArea('douglaseduardo104@gmail.com', true, false, 'nutricao'), true);
  assert.equal(canManageCentralArea('matheusharry201@gmail.com', true, false, 'marketing'), true);
  assert.equal(canManageCentralArea('nexusfitnessbr@gmail.com', true, true, 'marketing'), true);
});

test('resolveSafeFullName and pickBestPersonDisplayName hide emails and prefer full Name & Surname', () => {
  assert.equal(
    resolveSafeFullName('Douglas Eduardo Silva', 'Nutricionista NEXUSFIT'),
    'Douglas Eduardo Silva'
  );
  assert.equal(
    resolveSafeFullName('douglaseduardo104@gmail.com', 'Nutricionista NEXUSFIT'),
    'Nutricionista NEXUSFIT'
  );
  assert.equal(
    resolveSafeFullName('douglaseduardo104', 'Nutricionista NEXUSFIT', 'douglaseduardo104@gmail.com'),
    'Nutricionista NEXUSFIT'
  );
  assert.equal(
    pickBestPersonDisplayName({
      storedName: 'douglaseduardo104',
      profileName: 'Douglas Eduardo',
      associatedEmail: 'douglaseduardo104@gmail.com',
      fallback: 'Nutricionista NEXUSFIT',
    }),
    'Douglas Eduardo'
  );
  assert.equal(
    pickBestPersonDisplayName({
      storedName: 'Responsável · Nutrição',
      profileName: 'Douglas Eduardo',
      associatedEmail: 'douglaseduardo104@gmail.com',
      fallback: 'Nutricionista NEXUSFIT',
    }),
    'Douglas Eduardo'
  );
  assert.equal(
    pickBestPersonDisplayName({
      storedName: 'wesley@gmail.com',
      profileName: 'wsoaresdeoliveira18@gmail.com',
      associatedEmail: 'wsoaresdeoliveira18@gmail.com',
      fallback: 'Treinador NEXUSFIT',
    }),
    'Treinador NEXUSFIT'
  );
});
