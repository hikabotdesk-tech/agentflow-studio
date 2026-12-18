/**
 * AgentFlow Studio — ui/i18n.js
 *
 * Japanese / English dictionaries with strictly symmetric keys (enforced by
 * tests/ui.test.mjs). Strings are only ever inserted with textContent /
 * setAttribute — never innerHTML. No DOM access at import time.
 */

export const SUPPORTED_LANGS = Object.freeze(['ja', 'en']);
export const LANG_STORAGE_KEY = 'agentflow-studio.lang';

const ja = {
  /* app shell */
  'app.tagline': 'マルチAIエージェントを、図から設定ファイルへ。',
  'app.privacy': 'ブラウザ内完結・サーバー送信ゼロ',
  'app.github': 'GitHub',
  'lang.toggle': '言語を切り替え（日本語 / English）',

  /* toolbar */
  'tb.templates': 'テンプレート',
  'tb.addGroup': 'ノードを追加',
  'tb.editGroup': '編集',
  'tb.addOrchestrator': '+ 司令塔',
  'tb.addCoder': '+ 実装役',
  'tb.addResearcher': '+ 調査役',
  'tb.addReviewer': '+ レビュー役',
  'tb.addFallback': '+ 予備役',
  'tb.autoLayout': '自動レイアウト',
  'tb.undo': '元に戻す (Ctrl+Z)',
  'tb.redo': 'やり直す (Ctrl+Y)',
  'tb.reset': 'リセット',
  'tb.import': 'JSON読込',
  'tb.share': '共有リンク',

  /* templates */
  'tpl.cross-vendor-dev.title': 'クロスベンダー開発チーム',
  'tpl.cross-vendor-dev.desc': '司令塔が調査と実装を並列に走らせ、別社のAIが答えを見ずにレビュー。上限到達時は破線で他社に退避。',
  'tpl.pr-security-audit.title': '並列PR監査スクワッド',
  'tpl.pr-security-audit.desc': 'セキュリティ・性能・テストを3体が並列に監査し、別社AIが最終判定。上限到達時は他社が代行します。',
  'tpl.solo-maker-ship.title': 'ひとりメーカー出荷パイプライン',
  'tpl.solo-maker-ship.desc': '計画→仕様固定→コアとUI/文書を並列実装→ブラインドQA。一人でも回る出荷ライン。',
  'tpl.deep-research-brief.title': 'マルチエージェント調査＆ファクトチェック',
  'tpl.deep-research-brief.desc': '広く集める調査役と深く分析する調査役を並列に走らせ、別社AIが事実確認して要約します。',

  /* canvas */
  'canvas.label': 'ワークフロー キャンバス。ノードをドラッグして移動、右側の丸から別ノードへ接続できます。',
  'canvas.desc': '{nodes} ノード、{edges} 接続。',
  'canvas.zoomGroup': '拡大縮小',
  'canvas.zoomIn': '拡大',
  'canvas.zoomOut': '縮小',
  'canvas.fit': '全体表示',
  'canvas.hint': 'ノードをドラッグ移動・右の●から別ノードへ繋ぐ・線をダブルクリックで種別切替',
  'canvas.rateLimit': '429 RATE LIMIT',
  'canvas.fallbackBadge': 'FALLBACK',
  'canvas.captionBrand': 'AgentFlow Studio',

  /* HUD */
  'hud.grade': 'グレード {grade} · {score}/100',
  'hud.speedup': '並列化 {x}×',
  'hud.cost': '{cost}/実行',
  'hud.providers': '{n} プロバイダー',

  /* simulator */
  'sim.label': '実行シミュレーター',
  'sim.play': '▶ 実行シミュレート',
  'sim.pause': '⏸ 一時停止',
  'sim.replay': '▶ もう一度',
  'sim.reset': '↺ リセット',
  'sim.scrub': 'タイムライン',
  'sim.chaos': '⚡ レート制限カオス',
  'sim.chaosPill': '{provider} 429',
  'sim.chaosNone': 'ノードを追加すると、ここに各社の 429 スイッチが並びます。',
  'sim.idle': '▶ を押すと、並列に走る様子を再生します。⚡ をONにすると上限到達時の退避を確認できます。',
  'sim.blocked': 'この構成は実行できません: {reason}',
  'sim.finished': '完了 — 合計 {sec}秒・約 {cost}',
  'sim.reason.CYCLE_DETECTED': '循環参照があります',
  'sim.reason.unknown': '不明な理由',
  'sim.ev.node_start': '{node} が作業を開始',
  'sim.ev.handoff': '{from} → {to} へ引き継ぎ',
  'sim.ev.rate_limit': '{node}（{provider}）が 429 に到達',
  'sim.ev.fallback': '{from} → {to} へフォールバック',
  'sim.ev.node_done': '{node} が完了',
  'sim.ev.skipped': '{node} は実行されません',
  'sim.ev.complete': '全工程が完了',
  'sim.ev.other': '{type}: {node}',

  /* share kit */
  'share.label': 'X 共有キット',
  'share.caption': 'X Share Kit',
  'share.card': '🖼 X用シェアカード（1600×900 PNG）',
  'share.video': '🎬 6秒デモ動画（MP4 / WebM）',
  'share.copyUrl': '🔗 共有URLをコピー',
  'share.recording': '録画中… {p}%',
  'share.working': '生成中…',

  /* share card + demo clip */
  'card.speedup': '並列化による短縮',
  'card.cost': '1回あたりの概算コスト',
  'card.providers': 'プロバイダー数',
  'card.footer': 'ブラウザ内で生成 · 依存ゼロ · MIT',
  'clip.parallel': '並列に展開 → 全員が同時に動く',
  'clip.chaos': '⚡ {provider} が 429 → 他社へ自動フォールバック',
  'clip.chaosStall': '⚡ {provider} が 429 → 退避先が無いと止まる',

  /* right panel */
  'panel.label': 'スタジオパネル',
  'panel.compiler': 'コンパイル',
  'panel.linter': '診断・指標',
  'panel.inspector': '詳細',

  /* compiler */
  'out.formats': '出力フォーマット',
  'out.copy': 'コピー',
  'out.download': 'ダウンロード',
  'out.preview': 'コンパイル結果のプレビュー',
  'out.lines': '{n} 行',

  /* linter */
  'lint.title': 'アーキテクチャ診断',
  'lint.latency': '所要時間：直列 vs 並列',
  'lint.sequential': '直列',
  'lint.parallel': '並列',
  'lint.speedup': '{x}× 高速',
  'lint.cost': 'プロバイダー別コスト配分（概算）',
  'lint.costNote': '見積もりトークン量に比例して配分した概算です。',
  'lint.findings': '診断結果',
  'lint.clickHint': '項目をクリックすると対象ノードがキャンバス上で光ります。',
  'lint.allClear': '指摘事項はありません。盤石な構成です。',
  'lint.fixLabel': '直し方',
  'lint.nodesLabel': '対象',
  'lint.sev.error': '要修正',
  'lint.sev.warn': '注意',
  'lint.sev.info': '提案',
  'lint.sev.pass': 'OK',
  'lint.caption': '{nodes} ノード・{edges} 接続・{providers} プロバイダー',
  'grade.S': '盤石',
  'grade.A': '良好',
  'grade.B': '概ね良好',
  'grade.C': '要改善',
  'grade.D': '危険',

  'finding.NO_CYCLE.title': '実行経路に循環があります',
  'finding.NO_CYCLE.body': '委任・並列・レビューの線が輪になっています。エージェント同士が延々と依頼し合い、上限を溶かすおそれがあります。',
  'finding.NO_CYCLE.fix': '輪の途中の線を削除するか、戻る線を破線のフォールバックに変更してください。',
  'finding.LEAF_NO_REDELEGATE.title': '再委任ガードがありません',
  'finding.LEAF_NO_REDELEGATE.body': '末端の担当が「さらに他へ丸投げ禁止」になっていません。サブエージェントが孫エージェントを生み、利用枠を使い果たすことがあります。',
  'finding.LEAF_NO_REDELEGATE.fix': '対象ノードの詳細で「再委任ガード」をONにしてください。',
  'finding.CROSS_VENDOR_REVIEW.title': '別社によるレビューがありません',
  'finding.CROSS_VENDOR_REVIEW.body': 'レビュー役が実装役と同じ会社のAIです。同じ癖・同じ盲点を共有しやすく、見落としを拾えません。',
  'finding.CROSS_VENDOR_REVIEW.fix': 'レビュー役のモデルを実装役とは別会社のものに変更してください（例: 実装 Claude → レビュー Gemini）。',
  'finding.BLIND_REVIEW_PROMPT.title': 'ブラインドレビューになっていません',
  'finding.BLIND_REVIEW_PROMPT.body': 'レビュー役に「作者の意図や自己評価を見せない」指示がありません。先入観に引きずられた甘い判定になりがちです。',
  'finding.BLIND_REVIEW_PROMPT.fix': 'レビュー役の詳細で「ブラインドレビュー」をONにしてください。',
  'finding.RATE_LIMIT_RESILIENCE.title': '429 への備えがありません',
  'finding.RATE_LIMIT_RESILIENCE.body': '他社へ退避する破線（フォールバック）がありません。利用上限に当たると、その工程で全体が止まります。',
  'finding.RATE_LIMIT_RESILIENCE.fix': '主力ノードから別会社のノードへ「フォールバック」の線を引いてください。⚡ スイッチで動作を確認できます。',
  'finding.PROVIDER_CONCENTRATION.title': '1社に集中しています',
  'finding.PROVIDER_CONCENTRATION.body': '全ノードが同じプロバイダーです。契約枠を分散できず、その会社の障害や上限が即、全停止になります。',
  'finding.PROVIDER_CONCENTRATION.fix': '一部のノードのモデルを別会社に切り替えて、枠とリスクを分散してください。',
  'finding.SINGLE_ENTRY.title': '起点が1つに定まっていません',
  'finding.SINGLE_ENTRY.body': '依頼を受ける司令塔が無い、または複数あります。誰が最終責任を持つのか曖昧になります。',
  'finding.SINGLE_ENTRY.fix': '入口になる司令塔を1つだけにし、他のノードは線でぶら下げてください。',
  'finding.ORPHAN_NODES.title': 'どこにも繋がっていないノードがあります',
  'finding.ORPHAN_NODES.body': '線の無いノードは実行されず、コンパイル結果にも役割が反映されません。',
  'finding.ORPHAN_NODES.fix': '対象ノードを司令塔に繋ぐか、不要なら削除してください。',
  'finding.NO_CYCLE.ok': '循環はありません',
  'finding.LEAF_NO_REDELEGATE.ok': '末端の担当に再委任ガードあり',
  'finding.CROSS_VENDOR_REVIEW.ok': '別社によるレビューあり',
  'finding.BLIND_REVIEW_PROMPT.ok': 'ブラインドレビュー設定済み',
  'finding.RATE_LIMIT_RESILIENCE.ok': '他社へのフォールバック経路あり',
  'finding.PROVIDER_CONCENTRATION.ok': '複数社に分散済み',
  'finding.SINGLE_ENTRY.ok': '起点が明確',
  'finding.ORPHAN_NODES.ok': '孤立ノードなし',
  'finding.unknown.title': '診断: {id}',
  'finding.unknown.body': 'このチェックの説明は登録されていません。',
  'finding.unknown.fix': '—',

  /* inspector */
  'insp.metaTitle': 'ワークフロー',
  'insp.name': '名前',
  'insp.goal': 'ゴール',
  'insp.description': '説明',
  'insp.emptyHint': 'ノードや線をクリックすると、ここで詳細を編集できます。',
  'insp.nodeTitle': 'ノード',
  'insp.edgeTitle': '線',
  'insp.label': 'ラベル',
  'insp.role': '役割',
  'insp.model': 'モデル',
  'insp.customModel': 'カスタムモデル（自由入力）',
  'insp.customModelId': 'カスタムモデルID',
  'insp.customModelPlaceholder': '例: claude-opus-4-6, gemini-3-pro, deepseek-r1',
  'insp.provider': 'プロバイダー',
  'insp.route': '呼び出し方式',
  'insp.isolation': '作業の隔離',
  'insp.latency': '所要時間（秒）',
  'insp.tokens': '見積もりトークン（k）',
  'insp.guard': '再委任ガード',
  'insp.guardHint': 'さらに他のエージェントへ丸投げするのを禁止します。',
  'insp.blind': 'ブラインドレビュー',
  'insp.blindHint': '作者の意図や自己評価を伏せて判定します。',
  'insp.instructions': '個別の指示',
  'insp.duplicate': '複製',
  'insp.delete': '削除',
  'insp.kind': '種別',
  'insp.edgeLabel': 'ラベル',
  'insp.connection': '{from} → {to}',
  'insp.deleteEdge': '線を削除',
  'insp.missingNode': '(不明)',

  /* roles / kinds / routes / isolation */
  'role.orchestrator': '司令塔',
  'role.coder': '実装役',
  'role.researcher': '調査役',
  'role.reviewer': 'レビュー役',
  'role.fallback': '予備役',
  'role.guard': '門番',
  'role.planner': '設計役',
  'role.tester': 'テスト役',
  'role.writer': '執筆役',
  'role.designer': 'デザイン役',
  'role.verifier': '検証役',
  'kind.delegate': '委任',
  'kind.parallel': '並列',
  'kind.review': 'レビュー',
  'kind.fallback': '退避',
  'route.parent': '親が直接実行',
  'route.delegate_task': 'delegate_task',
  'route.subagent': 'サブエージェント',
  'route.swarm': 'スウォーム',
  'iso.shared': '共有',
  'iso.worktree': 'worktree',
  'iso.readonly': '読み取り専用',

  /* toasts */
  'toast.copied': 'コピーしました: {name}',
  'toast.copyFail': 'コピーに失敗しました。ブラウザの権限を確認してください。',
  'toast.downloaded': '保存しました: {name}',
  'toast.cardSaved': 'シェアカードを保存しました: {name}',
  'toast.cardFail': 'シェアカードの生成に失敗しました: {msg}',
  'toast.videoUnsupported': 'このブラウザは動画録画に未対応です。PC の Chrome / Edge / Firefox でお試しください（シェアカードPNGは使えます）。',
  'toast.videoSaved': 'デモ動画を保存しました: {name}',
  'toast.videoFail': '動画の録画に失敗しました: {msg}',
  'toast.shareCopied': '共有URLをコピーしました（設計図がURLに入っています）',
  'toast.shareTooLong': '共有URLをコピーしました。ただし長いので一部のサービスでは切れる場合があります。',
  'toast.shareTooLarge': '設計図が URL 上限（{max}）を超えるため共有URLにできません。JSON 出力をご利用ください。',
  'toast.loadedFromHash': '共有URLから設計図を読み込みました。出力するルール内容を確認してからご利用ください。',
  'toast.importOk': '読み込みました: {name}',
  'toast.importFail': '読み込めませんでした: {msg}',
  'toast.importTooBig': 'ファイルが大きすぎます（上限 {max}）。',
  'toast.importEmpty': 'ファイルが空です。',
  'toast.limitNodes': 'ノードは最大 {max} 個までです。',
  'toast.limitEdges': '線は最大 {max} 本までです。',
  'toast.edgeExists': 'その2つのノードは同じ種別の線で既に繋がっています。',
  'toast.selfLoop': '自分自身には繋げません。',
  'toast.nodeAdded': '{label} を追加しました',
  'toast.nodeDeleted': 'ノードを削除しました',
  'toast.edgeDeleted': '線を削除しました',
  'toast.edgeCreated': '{from} → {to} を繋ぎました',
  'toast.templateLoaded': 'テンプレートを読み込みました: {name}',
  'toast.layoutDone': '自動レイアウトしました',
  'toast.resetDone': '初期のテンプレートに戻しました',
  'toast.hashInvalid': 'URLの設計図を読み込めなかったため、標準テンプレートを開きました。',
  'toast.nothingToUndo': 'これ以上戻せません',
  'toast.nothingToRedo': 'やり直しはありません',
  'toast.cycleWarning': '循環が生まれました。診断を確認してください。',
  'toast.error': '予期しないエラー: {msg}',
};

const en = {
  /* app shell */
  'app.tagline': 'From a diagram of AI agents to ready-to-use config files.',
  'app.privacy': '100% in your browser · zero server uploads',
  'app.github': 'GitHub',
  'lang.toggle': 'Switch language (日本語 / English)',

  /* toolbar */
  'tb.templates': 'Templates',
  'tb.addGroup': 'Add node',
  'tb.editGroup': 'Edit',
  'tb.addOrchestrator': '+ Orchestrator',
  'tb.addCoder': '+ Coder',
  'tb.addResearcher': '+ Researcher',
  'tb.addReviewer': '+ Reviewer',
  'tb.addFallback': '+ Fallback',
  'tb.autoLayout': 'Auto-Layout',
  'tb.undo': 'Undo (Ctrl+Z)',
  'tb.redo': 'Redo (Ctrl+Y)',
  'tb.reset': 'Reset',
  'tb.import': 'Import JSON',
  'tb.share': 'Share Link',

  /* templates */
  'tpl.cross-vendor-dev.title': 'Cross-vendor dev team',
  'tpl.cross-vendor-dev.desc': 'An orchestrator fans research and coding out in parallel, then a different vendor reviews blind. Dashed wires reroute work when a quota is hit.',
  'tpl.pr-security-audit.title': 'Parallel PR audit squad',
  'tpl.pr-security-audit.desc': 'Security, performance and tests are audited in parallel by three agents; a different vendor gives the final verdict, and a backup takes over on 429.',
  'tpl.solo-maker-ship.title': 'Solo maker ship pipeline',
  'tpl.solo-maker-ship.desc': 'Plan, freeze the spec, build core and UI/docs in parallel, then blind QA. A shipping line one person can run.',
  'tpl.deep-research-brief.title': 'Multi-agent research & fact-check',
  'tpl.deep-research-brief.desc': 'A wide-ranging scout and a deep analyst run in parallel, another vendor fact-checks, and one agent writes the brief.',

  /* canvas */
  'canvas.label': 'Workflow canvas. Drag nodes to move them; drag from the round port on a node’s right edge to connect it to another node.',
  'canvas.desc': '{nodes} nodes, {edges} connections.',
  'canvas.zoomGroup': 'Zoom',
  'canvas.zoomIn': 'Zoom in',
  'canvas.zoomOut': 'Zoom out',
  'canvas.fit': 'Fit view',
  'canvas.hint': 'Drag nodes · drag from the ● on the right to connect · double-click a wire to change its kind',
  'canvas.rateLimit': '429 RATE LIMIT',
  'canvas.fallbackBadge': 'FALLBACK',
  'canvas.captionBrand': 'AgentFlow Studio',

  /* HUD */
  'hud.grade': 'Grade {grade} · {score}/100',
  'hud.speedup': 'Parallel {x}×',
  'hud.cost': '{cost}/run',
  'hud.providers': '{n} providers',

  /* simulator */
  'sim.label': 'Execution simulator',
  'sim.play': '▶ Simulate Run',
  'sim.pause': '⏸ Pause',
  'sim.replay': '▶ Replay',
  'sim.reset': '↺ Reset',
  'sim.scrub': 'Timeline',
  'sim.chaos': '⚡ Rate-Limit Chaos',
  'sim.chaosPill': '{provider} 429',
  'sim.chaosNone': 'Add nodes and each vendor’s 429 switch will appear here.',
  'sim.idle': 'Press ▶ to watch the parallel run. Flip a ⚡ switch to see work reroute when a quota is hit.',
  'sim.blocked': 'This workflow cannot run: {reason}',
  'sim.finished': 'Done — {sec}s total · about {cost}',
  'sim.reason.CYCLE_DETECTED': 'it contains a cycle',
  'sim.reason.unknown': 'unknown reason',
  'sim.ev.node_start': '{node} started working',
  'sim.ev.handoff': 'Handoff {from} → {to}',
  'sim.ev.rate_limit': '{node} ({provider}) hit a 429',
  'sim.ev.fallback': 'Falling back {from} → {to}',
  'sim.ev.node_done': '{node} finished',
  'sim.ev.skipped': '{node} will not run',
  'sim.ev.complete': 'All steps finished',
  'sim.ev.other': '{type}: {node}',

  /* share kit */
  'share.label': 'X share kit',
  'share.caption': 'X Share Kit',
  'share.card': '🖼 X Share Card (1600×900 PNG)',
  'share.video': '🎬 6s Demo Video (MP4 / WebM)',
  'share.copyUrl': '🔗 Copy Share URL',
  'share.recording': 'Recording… {p}%',
  'share.working': 'Rendering…',

  /* share card + demo clip */
  'card.speedup': 'Parallel speedup',
  'card.cost': 'Est. cost per run',
  'card.providers': 'Providers',
  'card.footer': 'Generated in your browser · zero dependencies · MIT',
  'clip.parallel': 'Parallel fan-out — every agent works at once',
  'clip.chaos': '⚡ {provider} hits 429 → automatic cross-vendor fallback',
  'clip.chaosStall': '⚡ {provider} hits 429 → no fallback, the run stalls',

  /* right panel */
  'panel.label': 'Studio panel',
  'panel.compiler': 'Compiler',
  'panel.linter': 'Linter & Metrics',
  'panel.inspector': 'Inspector',

  /* compiler */
  'out.formats': 'Output format',
  'out.copy': 'Copy',
  'out.download': 'Download',
  'out.preview': 'Compiled output preview',
  'out.lines': '{n} lines',

  /* linter */
  'lint.title': 'Architecture Linter',
  'lint.latency': 'Latency: sequential vs parallel',
  'lint.sequential': 'Sequential',
  'lint.parallel': 'Parallel',
  'lint.speedup': '{x}× faster',
  'lint.cost': 'Cost share by provider (est.)',
  'lint.costNote': 'Estimated, allocated in proportion to each node’s token budget.',
  'lint.findings': 'Findings',
  'lint.clickHint': 'Click a finding to light up the affected nodes on the canvas.',
  'lint.allClear': 'No findings. This architecture is rock solid.',
  'lint.fixLabel': 'How to fix',
  'lint.nodesLabel': 'Affects',
  'lint.sev.error': 'Fix',
  'lint.sev.warn': 'Warning',
  'lint.sev.info': 'Tip',
  'lint.sev.pass': 'OK',
  'lint.caption': '{nodes} nodes · {edges} wires · {providers} providers',
  'grade.S': 'Rock solid',
  'grade.A': 'Healthy',
  'grade.B': 'Mostly fine',
  'grade.C': 'Needs work',
  'grade.D': 'Risky',

  'finding.NO_CYCLE.title': 'Execution path contains a cycle',
  'finding.NO_CYCLE.body': 'Delegate / parallel / review wires form a loop, so agents can hand work back and forth forever and burn through quota.',
  'finding.NO_CYCLE.fix': 'Delete one wire in the loop, or turn the back-edge into a dashed fallback wire.',
  'finding.LEAF_NO_REDELEGATE.title': 'No re-delegation guard',
  'finding.LEAF_NO_REDELEGATE.body': 'A leaf agent is not forbidden from delegating further. Sub-agents can spawn grand-children and exhaust your usage limits.',
  'finding.LEAF_NO_REDELEGATE.fix': 'Turn on “No-Redelegation Guard” for the affected node in the Inspector.',
  'finding.CROSS_VENDOR_REVIEW.title': 'No cross-vendor review',
  'finding.CROSS_VENDOR_REVIEW.body': 'The reviewer uses the same vendor as the coder. Shared habits mean shared blind spots, so bugs slip through.',
  'finding.CROSS_VENDOR_REVIEW.fix': 'Switch the reviewer to another vendor’s model (e.g. coder Claude → reviewer Gemini).',
  'finding.BLIND_REVIEW_PROMPT.title': 'Review is not blind',
  'finding.BLIND_REVIEW_PROMPT.body': 'The reviewer is not told to ignore the author’s intent and self-assessment, which makes verdicts too lenient.',
  'finding.BLIND_REVIEW_PROMPT.fix': 'Turn on “Blind Review” for the reviewer in the Inspector.',
  'finding.RATE_LIMIT_RESILIENCE.title': 'No plan for a 429',
  'finding.RATE_LIMIT_RESILIENCE.body': 'There is no dashed fallback wire to another vendor, so one quota hit stalls the whole run.',
  'finding.RATE_LIMIT_RESILIENCE.fix': 'Draw a “fallback” wire from your main node to a node on a different vendor, then test it with a ⚡ switch.',
  'finding.PROVIDER_CONCENTRATION.title': 'Everything runs on one vendor',
  'finding.PROVIDER_CONCENTRATION.body': 'All nodes share one provider, so you cannot spread subscription quota and a single outage stops everything.',
  'finding.PROVIDER_CONCENTRATION.fix': 'Move some nodes to another vendor’s model to spread quota and risk.',
  'finding.SINGLE_ENTRY.title': 'No single entry point',
  'finding.SINGLE_ENTRY.body': 'There is no orchestrator that receives the request, or there are several, so ownership of the final answer is ambiguous.',
  'finding.SINGLE_ENTRY.fix': 'Keep exactly one orchestrator as the entry and hang the other nodes beneath it.',
  'finding.ORPHAN_NODES.title': 'Disconnected nodes',
  'finding.ORPHAN_NODES.body': 'Nodes without wires never run and their roles do not reach the compiled files.',
  'finding.ORPHAN_NODES.fix': 'Connect the node to the orchestrator, or delete it if it is not needed.',
  'finding.NO_CYCLE.ok': 'No cycles',
  'finding.LEAF_NO_REDELEGATE.ok': 'Leaf agents are guarded against re-delegation',
  'finding.CROSS_VENDOR_REVIEW.ok': 'Reviewed by another vendor',
  'finding.BLIND_REVIEW_PROMPT.ok': 'Reviews are blind',
  'finding.RATE_LIMIT_RESILIENCE.ok': 'Cross-vendor fallback path in place',
  'finding.PROVIDER_CONCENTRATION.ok': 'Spread across vendors',
  'finding.SINGLE_ENTRY.ok': 'Clear entry point',
  'finding.ORPHAN_NODES.ok': 'No disconnected nodes',
  'finding.unknown.title': 'Check: {id}',
  'finding.unknown.body': 'No description is registered for this check.',
  'finding.unknown.fix': '—',

  /* inspector */
  'insp.metaTitle': 'Workflow',
  'insp.name': 'Name',
  'insp.goal': 'Goal',
  'insp.description': 'Description',
  'insp.emptyHint': 'Click a node or a wire to edit it here.',
  'insp.nodeTitle': 'Node',
  'insp.edgeTitle': 'Wire',
  'insp.label': 'Label',
  'insp.role': 'Role',
  'insp.model': 'Model',
  'insp.customModel': 'Custom model (free input)',
  'insp.customModelId': 'Custom model ID',
  'insp.customModelPlaceholder': 'e.g. claude-opus-4-6, gemini-3-pro, deepseek-r1',
  'insp.provider': 'Provider',
  'insp.route': 'Route',
  'insp.isolation': 'Isolation',
  'insp.latency': 'Latency (sec)',
  'insp.tokens': 'Est. tokens (k)',
  'insp.guard': 'No-Redelegation Guard',
  'insp.guardHint': 'Forbids this agent from handing work on to other agents.',
  'insp.blind': 'Blind Review',
  'insp.blindHint': 'Judges without seeing the author’s intent or self-assessment.',
  'insp.instructions': 'Instructions',
  'insp.duplicate': 'Duplicate',
  'insp.delete': 'Delete',
  'insp.kind': 'Kind',
  'insp.edgeLabel': 'Label',
  'insp.connection': '{from} → {to}',
  'insp.deleteEdge': 'Delete wire',
  'insp.missingNode': '(missing)',

  /* roles / kinds / routes / isolation */
  'role.orchestrator': 'Orchestrator',
  'role.coder': 'Coder',
  'role.researcher': 'Researcher',
  'role.reviewer': 'Reviewer',
  'role.fallback': 'Fallback',
  'role.guard': 'Guard',
  'role.planner': 'Planner',
  'role.tester': 'Tester',
  'role.writer': 'Writer',
  'role.designer': 'Designer',
  'role.verifier': 'Verifier',
  'kind.delegate': 'delegate',
  'kind.parallel': 'parallel',
  'kind.review': 'review',
  'kind.fallback': 'fallback',
  'route.parent': 'Run in parent',
  'route.delegate_task': 'delegate_task',
  'route.subagent': 'Sub-agent',
  'route.swarm': 'Swarm',
  'iso.shared': 'Shared',
  'iso.worktree': 'worktree',
  'iso.readonly': 'Read-only',

  /* toasts */
  'toast.copied': 'Copied: {name}',
  'toast.copyFail': 'Copy failed. Check your browser’s clipboard permission.',
  'toast.downloaded': 'Saved: {name}',
  'toast.cardSaved': 'Share card saved: {name}',
  'toast.cardFail': 'Could not render the share card: {msg}',
  'toast.videoUnsupported': 'Video recording is not supported in this browser. Try desktop Chrome / Edge / Firefox (the share-card PNG still works).',
  'toast.videoSaved': 'Demo video saved: {name}',
  'toast.videoFail': 'Recording failed: {msg}',
  'toast.shareCopied': 'Share URL copied — the whole workflow lives in the link.',
  'toast.shareTooLong': 'Share URL copied, but it is long and some services may truncate it.',
  'toast.shareTooLarge': 'This workflow exceeds the share-URL limit ({max}). Export workflow.json instead.',
  'toast.loadedFromHash': 'Loaded workflow from a shared link — review generated rules before using them.',
  'toast.importOk': 'Imported: {name}',
  'toast.importFail': 'Could not import: {msg}',
  'toast.importTooBig': 'That file is too large (limit {max}).',
  'toast.importEmpty': 'That file is empty.',
  'toast.limitNodes': 'A workflow can have at most {max} nodes.',
  'toast.limitEdges': 'A workflow can have at most {max} wires.',
  'toast.edgeExists': 'Those two nodes are already connected by a wire of that kind.',
  'toast.selfLoop': 'A node cannot connect to itself.',
  'toast.nodeAdded': 'Added {label}',
  'toast.nodeDeleted': 'Node deleted',
  'toast.edgeDeleted': 'Wire deleted',
  'toast.edgeCreated': 'Connected {from} → {to}',
  'toast.templateLoaded': 'Template loaded: {name}',
  'toast.layoutDone': 'Layout updated',
  'toast.resetDone': 'Restored the default template',
  'toast.hashInvalid': 'The workflow in the URL could not be read, so the default template was opened.',
  'toast.nothingToUndo': 'Nothing to undo',
  'toast.nothingToRedo': 'Nothing to redo',
  'toast.cycleWarning': 'That created a cycle. Check the linter.',
  'toast.error': 'Unexpected error: {msg}',
};

export const DICT = Object.freeze({ ja: Object.freeze(ja), en: Object.freeze(en) });

/** Pick the UI language from the stored choice, else the browser language list. */
export function detectLang(stored, navigatorLanguages) {
  if (SUPPORTED_LANGS.includes(stored)) return stored;
  let list = navigatorLanguages;
  if (list === undefined && typeof navigator !== 'undefined') {
    list = navigator.languages && navigator.languages.length ? navigator.languages : navigator.language;
  }
  const arr = Array.isArray(list) ? list : [list];
  const first = arr.find((l) => typeof l === 'string' && l.length > 0);
  return first && /^ja\b/i.test(first) ? 'ja' : 'en';
}

/** True when `key` exists in the given language table. */
export function hasKey(lang, key) {
  const table = DICT[lang] || DICT.en;
  return Object.prototype.hasOwnProperty.call(table, key);
}

/** Translate a key with safe {param} interpolation; falls back to English, then to the key itself. */
export function t(lang, key, params) {
  const table = DICT[lang] || DICT.en;
  let s = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : DICT.en[key];
  if (typeof s !== 'string') return key;
  if (params) {
    s = s.replace(/\{(\w+)\}/g, (m, k) => {
      const v = Object.prototype.hasOwnProperty.call(params, k) ? params[k] : undefined;
      return v !== undefined && v !== null ? String(v) : m;
    });
  }
  return s;
}

/** Translate `prefix.id` when known, otherwise return `fallback` (default: the raw id). */
export function tOr(lang, key, fallback) {
  return hasKey(lang, key) || hasKey('en', key) ? t(lang, key) : fallback;
}

/**
 * Apply translations to a DOM subtree (textContent / setAttribute only).
 *   data-i18n="key"        → textContent
 *   data-i18n-aria="key"   → aria-label
 *   data-i18n-title="key"  → title
 */
export function applyTranslations(root, lang) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(lang, el.getAttribute('data-i18n'));
  });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(lang, el.getAttribute('data-i18n-aria')));
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    el.setAttribute('title', t(lang, el.getAttribute('data-i18n-title')));
  });
}
