// Run with: node scripts/test-website-demos.cjs [--record]
// --record 才额外写入动画关键帧和整页截图。
const { chromium } = require('playwright');
const {
  writeFileSync,
  readFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  cpSync,
  readdirSync,
} = require('node:fs');
const { join, resolve, extname, sep } = require('node:path');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const root = resolve(__dirname, '..');
const output = join(root, 'output/website-demos');
const record = process.argv.includes('--record');
const frames = join(root, 'output/playwright/affine-implementation');
const temp = mkdtempSync(join(tmpdir(), 'brevia-demos-'));

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1200, height: 750 } });
  const win = await context.newPage();
  let cdp;
  const errors = [];
  win.on('pageerror', (error) => errors.push(error.message));
  win.on('console', (event) => {
    if (event.type() === 'error') errors.push(event.location().url + ' ' + event.text());
  });
  async function capture(file) {
    await win.evaluate(() => document.fonts.ready);
    await win.screenshot({ path: file, animations: 'disabled' });
  }
  const server = createServer((request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (path === '/__github-repo__') {
      response.writeHead(200, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      });
      response.end(JSON.stringify({ stargazers_count: 1234 }));
      return;
    }
    const deployed = path.startsWith('/__deployed__/');
    const base = deployed ? join(temp, 'site') : root;
    const file = resolve(
      base,
      '.' + decodeURIComponent(deployed ? path.slice('/__deployed__'.length) : path),
    );
    if (!file.startsWith(base + sep)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const data = readFileSync(file);
      const types = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.wasm': 'application/wasm',
        '.png': 'image/png',
      };
      response
        .writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' })
        .end(data);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const siteURL = `http://127.0.0.1:${server.address().port}`;
  await context.route('https://api.github.com/repos/zerolovesea/Brevia', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ stargazers_count: 1234 }),
    }),
  );
  const waitForMotion = () =>
    win.waitForFunction(() => !!window.productMotion, undefined, { timeout: 5000 });
  const loadHome = async (language, directory = 'website', hash = '') => {
    await win.evaluate(`sessionStorage.setItem('lang-selected', '${language}')`);
    await win.goto(`${siteURL}/${directory}/index-${language}.html${hash ? '#' + hash : ''}`);
  };
  try {
    await import('./test-github-stars.mjs');
    for (const locale of ['zh', 'en']) {
      await win.setViewportSize({ width: 1280, height: 800 });
      await win.goto(
        `${siteURL}/website/product-motion.html?scene=capsule&lang=${locale}&manual=1`,
      );
      await waitForMotion();
      for (const [time, phase, expanded, tab] of [
        [3000, 'recording', false, 'captions'],
        [6500, 'recording', true, 'captions'],
        [10500, 'recording', true, 'notes'],
        [13500, 'recording', true, 'notes'],
        [15500, 'paused', true, 'captions'],
        [17500, 'recording', true, 'captions'],
        [18500, 'saving', false, 'captions'],
        [19500, 'failed', false, 'captions'],
        [21500, 'saving', false, 'captions'],
        [22500, 'saved', false, 'captions'],
        [32500, 'recording', true, 'captions'],
        [10500, 'recording', true, 'notes'],
      ]) {
        const state = await win.evaluate(`(() => {
            productMotion.seek(${time});
            const doc = document.querySelector('.capsule-demo-window').contentDocument;
            const pill = doc.querySelector('.recording-pill').getBoundingClientRect();
            return {phase:doc.body.dataset.phase, expanded:!doc.querySelector('#capsule-panel').hidden,
              tab:doc.querySelector('[aria-selected="true"]').dataset.tab,
              suggestion:doc.querySelector('#capsule-suggestion').textContent.trim(),
              pinned:doc.querySelector('#capsule-pin').getAttribute('aria-pressed'),
              retry:doc.querySelector('.capsule-stop').getAttribute('aria-label'),
              fits:pill.left>=0 && pill.right<=464 && pill.bottom<=470,
              synced:document.querySelector('.capsule-demo-app').contentDocument.querySelector('#timer').textContent.endsWith(doc.querySelector('#capsule-time').textContent),
              notes:doc.querySelector('#capsule-notes').textContent};
          })()`);
        assert.equal(state.synced, true, `${locale}/capsule: timer differs from main window`);
        assert.equal(state.phase, phase);
        assert.equal(state.expanded, expanded);
        assert.equal(state.tab, tab);
        assert.equal(state.fits, true, `${locale}/capsule: clipped controls`);
        if (time === 10500) assert.ok(state.suggestion.length > 0);
        if (time === 13500) {
          assert.equal(state.suggestion, '');
          assert.equal(state.pinned, 'true');
          assert.ok(
            state.notes.includes(
              locale === 'zh' ? '周五前完成内部验收' : 'Complete internal acceptance',
            ),
          );
        }
        if (phase === 'failed')
          assert.equal(state.retry, locale === 'zh' ? '重试保存' : 'Retry saving');
        if (record && time < 26000) await capture(join(output, `capsule-${locale}-${time}.png`));
      }
      console.log(`PASS motion ${locale}/capsule (states, controls and reverse seek)`);
      for (const scene of [
        'tour',
        'live',
        'summary',
        'library',
        'phone-live',
        'phone-offline',
        'pair-microphone',
        'pair-field',
      ]) {
        const phone = scene.startsWith('phone-');
        await win.setViewportSize({ width: phone ? 390 : 1280, height: phone ? 844 : 800 });
        await win.goto(
          `${siteURL}/website/product-motion.html?scene=${scene}&lang=${locale}&manual=1`,
        );
        await waitForMotion();
        if (scene === 'tour') {
          const libraryRows = await win.evaluate(`(() => {
              productMotion.seek(0);
              const rows = [...document.querySelectorAll('.meeting-row')];
              return {count: rows.length, maxHeight: Math.max(...rows.map(row => row.getBoundingClientRect().height))};
            })()`);
          assert.equal(libraryRows.count, 4);
          assert.ok(libraryRows.maxHeight <= 50, '概览四行会议保持概念图密度');
        }
        const states = [];
        for (const time of scene === 'pair-microphone'
          ? [2000, 8000, 26000]
          : scene === 'library'
            ? [1000, 4500, 10500]
            : ['live', 'summary'].includes(scene)
              ? [2000, 6000, 10500]
              : [2000, 8000, 17000]) {
          states.push(
            await win.evaluate(`(() => {
              productMotion.seek(${time});
              const translation = document.querySelector('#translation-toggle');
              if (translation && !translation.querySelector('svg')) throw Error('Translation control must keep the application icon');
              return { text: document.querySelector('#motion-stage').innerText,
                overflow: document.documentElement.scrollWidth > innerWidth,
                visible: !document.querySelector('.view') || getComputedStyle(document.querySelector('.view.active')).opacity === '1',
                segments: document.querySelectorAll('.segment').length,
                notes: document.querySelectorAll('.notes-editor li').length,
                rows: document.querySelectorAll('.meeting-row').length,
                search: document.querySelector('#meeting-search')?.value,
                summary: document.querySelector('.summary-body')?.innerText,
                collaborationPhase: document.querySelector('.collab-scene')?.dataset.phase,
                appShell: document.querySelector('.collab-desktop iframe')?.contentDocument.querySelectorAll('.app-shell #live-view').length,
                phoneText: document.querySelector('.collab-phone')?.innerText,
                computerText: document.querySelector('.collab-desktop iframe')?.contentDocument.body.innerText,
                summaryWide: !document.querySelector('.detail-layout') || document.querySelector('.final-transcript').getBoundingClientRect().width >= document.querySelector('.detail-layout').getBoundingClientRect().width - 1,
              };
            })()`),
          );
        }
        states.forEach((state) => {
          assert.equal(state.overflow, false, `${locale}/${scene}: motion viewport overflow`);
          assert.equal(state.visible, true);
          assert.equal(
            state.summaryWide,
            true,
            `${locale}/${scene}: summary must use the full reading area`,
          );
        });
        assert.notEqual(states[0].text, states[1].text, `${locale}/${scene}: no functional motion`);
        if (scene === 'tour') {
          const flow = await win.evaluate(`(() => {
              const states = [1000, 2150, 2900, 14000, 26000, 29000].map(time => {
                productMotion.seek(time);
                return {phase: document.querySelector('#motion-stage').dataset.tourPhase,
                  title: document.querySelector('#meeting-title').value,
                  options: !document.querySelector('#capture-mode-mount .flow-select-options').hidden,
                  notes: document.querySelectorAll('.notes-editor li').length,
                  summary: document.querySelector('.summary-body')?.innerText};
              });
              return {duration:productMotion.duration, states};
            })()`);
          assert.equal(flow.duration, 28000);
          assert.deepEqual(
            flow.states.map((state) => state.phase),
            ['home', 'prepare', 'prepare', 'live', 'summary', 'home'],
          );
          assert.ok(flow.states[1].title.length > 0, 'Tour types the meeting title');
          assert.equal(flow.states[2].options, true, 'Audio source cards stay visible');
          for (const height of [720, 800]) {
            await win.setViewportSize({ width: 1280, height: height });
            await win.evaluate(async () => {
              window.productMotion.seek(2900);
              await document.fonts.ready;
              await new Promise(requestAnimationFrame);
            });
            const prepare = await win.evaluate(`(() => {
                const view = document.querySelector('#prepare-view');
                const source = view.querySelector('fieldset').getBoundingClientRect();
                const status = view.querySelector('.prepare-input-status').getBoundingClientRect();
                const button = view.querySelector('.primary-action').getBoundingClientRect();
                return {
                  heading: view.querySelector('h1').textContent,
                  fields: [...view.querySelectorAll('.form-grid input')].map(input => input.name),
                  extras: [...view.querySelectorAll('[data-prepare-extra-settings] input')].map(input => input.name),
                  sources: [...view.querySelectorAll('[role=radio]')].map(button => button.dataset.value),
                  selected: view.querySelector('[role=radio][aria-checked=true]')?.dataset.value,
                  dropdowns: view.querySelectorAll('#capture-mode-mount .flow-select-toggle:not([hidden])').length,
                  language: view.querySelector('[name=meeting-language]').value,
                  model: view.querySelector('[name=refined-model]').value,
                  recordIcon: !!view.querySelector('.primary-action .interface-icon'),
                  libraryActive: document.querySelector('#all-meetings').classList.contains('active'),
                  fits: source.bottom <= status.top && status.bottom <= button.top && button.bottom <= innerHeight,
                };
              })()`);
            assert.equal(prepare.heading, locale === 'zh' ? '新建会议' : 'New meeting');
            assert.deepEqual(prepare.fields, [
              'meeting-workspace',
              'meeting-language',
              'translation-target',
            ]);
            assert.deepEqual(prepare.extras, ['meeting-speakers', 'refined-model']);
            assert.deepEqual(prepare.sources, ['mic', 'system', 'both', 'phone']);
            assert.equal(prepare.selected, 'both');
            assert.equal(prepare.dropdowns, 0, 'Sources use official radio cards');
            assert.equal(prepare.language, locale === 'zh' ? 'zh' : 'auto');
            assert.equal(
              prepare.model,
              locale === 'zh' ? 'funasr-nano-mlx' : 'parakeet-tdt-0.6b-v3-mlx',
            );
            assert.equal(prepare.recordIcon, true);
            assert.equal(
              prepare.libraryActive,
              false,
              'Only Start meeting is selected in the sidebar',
            );
            assert.equal(
              prepare.fits,
              true,
              `${locale}/prepare: sources, levels and record button must fit at ${height}px`,
            );
          }
          if (record) await capture(join(frames, `prepare-${locale}.png`));
          assert.equal(flow.states[3].notes, 1, 'Tour demonstrates note acceptance once');
          assert.ok(flow.states[4].summary.includes(locale === 'zh' ? '行动项' : 'Action items'));
          assert.equal(flow.states[5].notes, 0, 'Tour resets notes when the next meeting starts');
        }
        if (scene === 'live') {
          assert.equal(states[2].segments, 5);
          assert.equal(states[2].notes, 1);
          const ordering = await win.evaluate(`(() => {
              productMotion.seek(3500);
              const source = document.querySelector('#transcript-scroll').innerText;
              const noEarlyNotes = document.querySelectorAll('.notes-editor li').length === 0 && document.querySelector('[data-ai-suggestion]').hidden;
              productMotion.seek(4400);
              return {noEarlyNotes, sourceUnchanged:source === document.querySelector('#transcript-scroll').innerText,
                suggestion:!document.querySelector('[data-ai-suggestion]').hidden};
            })()`);
          assert.equal(
            ordering.noEarlyNotes,
            true,
            'Transcript must finish before AI extraction begins',
          );
          assert.equal(ordering.sourceUnchanged, true, 'AI reviews completed source text');
          assert.equal(ordering.suggestion, true);
          const acceptance = await win.evaluate(
            `(()=>{productMotion.seek(5000);const before=document.querySelector('.notes-editor').innerText;const label=document.querySelector('.ai-suggestion-type').textContent;productMotion.seek(5200);return {before,after:document.querySelector('.notes-editor').innerText,label,checkboxes:document.querySelectorAll('.notes-editor input[type=checkbox]').length,headings:document.querySelectorAll('.notes-editor h2').length,flying:document.querySelectorAll('.motion-accepted-note').length}})()`,
          );
          assert.equal(acceptance.before.includes(locale === 'zh' ? '既定范围' : 'agreed'), false);
          assert.ok(acceptance.after.includes(locale === 'zh' ? '既定范围' : 'agreed'));
          assert.equal(acceptance.label, locale === 'zh' ? '可能的决策' : 'Possible decision');
          assert.equal(acceptance.checkboxes, 0);
          assert.equal(acceptance.headings, 0);
          assert.equal(acceptance.flying, 0);
          const repeatedAccepts = await win.evaluate(`(() => {
              return [6300,7700,9100,11000].map(time => {
                productMotion.seek(time);
                return {suggestion:!document.querySelector('[data-ai-suggestion]').hidden,
                  cursor:!document.querySelector('.motion-cursor').hidden,
                  notes:document.querySelectorAll('.notes-editor li').length};
              });
            })()`);
          repeatedAccepts.forEach((state) => {
            assert.equal(state.suggestion, false, 'No repeated suggestion after acceptance');
            assert.equal(state.cursor, false, 'No repeated confirmation click');
            assert.equal(state.notes, 1, 'Keep the accepted note visible');
          });
          const acceptedUI = await win.evaluate(`(() => {
              productMotion.seek(6600);
              const root=document.querySelector('[data-live-notes-root]');
              return {suggestionInside:root.contains(document.querySelector('[data-ai-suggestion]')),
                toolbarVisible:root.querySelector('.notes-toolbar').checkVisibility(),
                toast:document.querySelector('#toast.visible')?.innerText};
            })()`);
          assert.equal(
            acceptedUI.suggestionInside,
            true,
            'Suggestions share the official notes surface',
          );
          assert.equal(
            acceptedUI.toolbarVisible,
            true,
            'The meeting toolbar stays visible after accepting a suggestion',
          );
          assert.equal(acceptedUI.toast, locale === 'zh' ? '已加入笔记' : 'Added to notes');
          if (record) await capture(join(frames, `notes-added-${locale}.png`));
        }
        if (scene === 'tour') {
          const choreography = await win.evaluate(`(() => {
              const at = 9750;
              const cursor = document.querySelector('.motion-cursor');
              productMotion.seek(at);
              const first = cursor.style.transform;
              const clicking = cursor.dataset.clicking === 'true' && getComputedStyle(cursor, '::before').display === 'block';
              const target = document.querySelector('[data-ai-accept]');
              const pointer = cursor.getBoundingClientRect(), button = target.getBoundingClientRect();
              const hitsTarget = pointer.left >= button.left - 1 && pointer.left <= button.right + 1 && pointer.top >= button.top - 1 && pointer.top <= button.bottom + 1;
              productMotion.seek(2000);
              productMotion.seek(at);
              return {first, repeated: cursor.style.transform, clicking, hitsTarget};
            })()`);
          assert.equal(choreography.first, choreography.repeated, 'Cursor seeks deterministically');
          assert.equal(choreography.clicking, true, `${locale}/${scene}: click ripple missing`);
          assert.equal(
            choreography.hitsTarget,
            true,
            `${locale}/${scene}: cursor misses its target`,
          );
        }
        assert.equal(
          await win.evaluate("document.querySelector('.motion-camera') === null"),
          true,
          `${locale}/${scene}: demos must not zoom or pan`,
        );
        if (scene === 'summary') {
          const layout = await win.evaluate(`(() => {
              productMotion.seek(6000);
              const view = document.querySelector('#detail-view');
              const header = view.querySelector('.detail-layout').getBoundingClientRect().top - view.getBoundingClientRect().top;
              const toggle = view.querySelector('[data-summary-participants-toggle]');
              const people = view.querySelector('#' + toggle.getAttribute('aria-controls'));
              return { header, roster: people.querySelectorAll('.summary-participant-person').length,
                count: toggle.querySelector('.summary-participant-count').textContent.trim(),
                collapsed: toggle.getAttribute('aria-expanded') === 'false' && !people.matches(':popover-open'),
                overflow: view.querySelector('.final-transcript').scrollWidth > view.querySelector('.final-transcript').clientWidth,
                panel: view.querySelector('[data-detail-panel="summary"]').classList.contains('detail-summary-panel'),
                opaque: [0,100,11990,12000].every(time => {productMotion.seek(time);return getComputedStyle(document.querySelector('#motion-stage')).opacity === '1'})};
            })()`);
          assert.ok(layout.header < 160, `${locale}: detail header must remain compact`);
          assert.equal(layout.roster, 4);
          assert.ok(layout.count.endsWith(' ' + layout.roster));
          assert.ok(layout.collapsed, 'The roster is initially collapsed');
          assert.equal(layout.panel, true);
          assert.equal(layout.overflow, false);
          assert.equal(layout.opaque, true, 'Demo loops must never fade the entire app');
        }
        if (scene === 'summary') {
          assert.ok(states[0].summary.includes(locale === 'zh' ? '会议摘要' : 'Overview'));
          const generation = await win.evaluate(`(() => {
              return [500,1200,3000,5000,5300,8000,12500].map(time => {
                productMotion.seek(time);
                const task=document.querySelector('#summary-progress');
                return {body:document.querySelector('.summary-body')?.innerText,
                  preview:!!document.querySelector('.summary-body[data-summary-in-progress]'),
                  taskVisible:!task.hidden, inSidebar:!!task.closest('.sidebar #task-cards'),
                  progress:Number(task.querySelector('[role=progressbar]').getAttribute('aria-valuenow')),
                  step:task.dataset.stage, canGenerate:!!document.querySelector('[data-generate-summary]:not([disabled])'),
                  canCopy:!!document.querySelector('[data-copy-summary]'),
                  pending:!!document.querySelector('.detail-content-toolbar [aria-busy=true] [data-summary-stage]')};
              });
            })()`);
          assert.equal(generation[0].taskVisible, false);
          assert.equal(generation[0].canGenerate, true);
          generation.slice(1, 4).forEach((state) => {
            assert.equal(state.taskVisible, true);
            assert.equal(state.inSidebar, true);
            assert.equal(state.preview, true, 'Draft stays in the preview until completion');
            assert.equal(state.canCopy, false);
            assert.equal(state.pending, true);
          });
          assert.ok(
            generation[1].progress < generation[2].progress &&
              generation[2].progress < generation[3].progress,
          );
          assert.deepEqual(
            generation.slice(1, 5).map((state) => state.step),
            ['summary.prepare', 'summary.generating', 'summary.saving', 'summary.complete'],
          );
          assert.equal(generation[1].body, '');
          assert.ok(generation[2].body.includes(locale === 'zh' ? '会议摘要' : 'Overview'));
          assert.ok(generation[3].body.length > generation[2].body.length);
          assert.equal(generation[4].preview, false);
          assert.equal(generation[4].progress, 100);
          assert.equal(generation[4].canCopy, true);
          assert.equal(generation[4].pending, false);
          assert.equal(generation[4].body, generation[5].body, 'Completed summary appears in full');
          assert.equal(generation[6].body, undefined, 'Loop clears the previous summary');
          assert.equal(generation[6].taskVisible, false);
          if (record) {
            for (const [name, time] of [
              ['task', 3000],
              ['complete', 6000],
            ]) {
              await win.evaluate((at) => window.productMotion.seek(at), time);
              await capture(join(frames, `summary-${name}-${locale}.png`));
            }
          }
          assert.ok(states[2].summary.includes(locale === 'zh' ? '行动项' : 'Action items'));
        }
        if (scene === 'library') {
          assert.equal(states[1].rows, 1);
          assert.equal(states[2].rows, 4);
          assert.equal(states[1].search, locale === 'zh' ? '产品' : 'Product');
        }
        if (scene.startsWith('pair-')) {
          assert.equal(states[2].appShell, 1, 'Desktop screen must use the actual app shell');
          const word = locale === 'zh' ? '周四' : 'Thursday';
          assert.ok(states[2].computerText.includes(word));
          if (scene === 'pair-microphone') {
            assert.equal(states[0].collaborationPhase, 'scan');
            assert.equal(
              states[2].phoneText.includes(word),
              false,
              'Computer-initiated microphone sessions keep text on desktop',
            );
            const confirmation = await win.evaluate(
              "productMotion.seek(4200);!document.querySelector('.collab-approval').hidden&&!document.querySelector('.collab-desktop iframe').contentDocument.querySelector('#mobile-approval').hidden",
            );
            assert.equal(confirmation, true, 'Scanning must lead to desktop approval');
            const actions = await win.evaluate(
              `(()=>{const child=document.querySelector('.collab-desktop iframe').contentDocument;productMotion.seek(500);const tap=!document.querySelector('.collab-connect').hidden;productMotion.seek(2200);const aligning=document.querySelector('.collab-scene').dataset.scanAction;productMotion.seek(3500);const locked=document.querySelector('.collab-scene').dataset.scanAction;productMotion.seek(5000);const phoneCode=document.querySelector('.collab-verification').textContent,computerCode=child.querySelector('.mobile-verification').textContent;productMotion.seek(9000);const expanded=child.querySelector('#phone-device-mount .flow-select-toggle').getAttribute('aria-expanded');const choice=child.querySelector('#phone-device-mount [data-flow-select-choice]').textContent;productMotion.seek(10500);return {tap,aligning,locked,phoneCode,computerCode,expanded,choice,selected:child.querySelector('.capture-source-list [data-value=phone]').getAttribute('aria-checked'),closed:child.querySelector('#phone-device-mount .flow-select-options').hidden}})()`,
            );
            assert.equal(actions.tap, true);
            assert.equal(actions.aligning, 'align');
            assert.equal(actions.locked, 'locked');
            assert.match(actions.phoneCode, /^[A-F0-9]{8}$/);
            assert.equal(actions.phoneCode, actions.computerCode);
            assert.equal(actions.expanded, 'true');
            assert.ok(actions.choice.includes('iPhone'));
            assert.equal(actions.selected, 'true');
            assert.equal(actions.closed, true);
          } else {
            assert.equal(states[0].collaborationPhase, 'ready');
            assert.equal(states[1].collaborationPhase, 'recording');
            assert.equal(states[2].collaborationPhase, 'return');
            assert.ok(
              states[2].phoneText.includes(word),
              'Phone-initiated sessions return computed text to phone',
            );
          }
        }
        const repeated = await win.evaluate(
          `(() => { productMotion.seek(productMotion.duration + ${scene === 'library' ? 1000 : 2000}); return document.querySelector('#motion-stage').innerText; })()`,
        );
        assert.equal(
          repeated,
          states[0].text,
          `${locale}/${scene}: loop must reset without accumulating content`,
        );
        console.log(`PASS motion ${locale}/${scene} (progress and loop)`);
      }
      const shots = {};
      for (const shot of ['captions', 'notes']) {
        await win.setViewportSize({ width: 1280, height: 800 });
        await win.goto(
          `${siteURL}/website/product-motion.html?scene=live&shot=${shot}&lang=${locale}&manual=1`,
        );
        await waitForMotion();
        shots[shot] = await win.evaluate(`(() => {
            const sample = time => {
              productMotion.seek(time);
              return {source:document.querySelector('#transcript-scroll').innerText,
                notes:document.querySelectorAll('.notes-editor li').length,
                suggestion:!document.querySelector('[data-ai-suggestion]').hidden,
                translations:document.querySelectorAll('#transcript-scroll .translation').length,
                layoutToggle:!!document.querySelector('[data-toggle-live-mode]')};
            };
            return [sample(500),sample(1100),sample(1900),sample(7000)];
          })()`);
      }
      assert.ok(
        shots.captions[3].source.length > shots.captions[0].source.length,
        'Transcription streams new utterances',
      );
      assert.equal(shots.captions[0].translations, 0);
      assert.equal(shots.captions[3].translations, 5, 'Translation follows enabling the feature');
      assert.equal(shots.captions[3].layoutToggle, false);
      assert.ok(
        shots.captions.every((state) => state.notes === 0 && !state.suggestion),
        'Transcription must not duplicate the AI notes demo',
      );
      assert.ok(
        shots.notes.every((state) => state.source === shots.notes[0].source),
        'AI notes use stable, completed evidence',
      );
      assert.equal(shots.notes[1].notes, 0, 'A suggestion is not a saved note');
      assert.equal(shots.notes[1].suggestion, true);
      assert.equal(shots.notes[2].notes, 1, 'Only accepting a suggestion adds it to the notes');
      assert.equal(shots.notes[3].notes, 1);
      assert.equal(
        shots.notes[3].suggestion,
        false,
        'AI notes demo accepts only one suggestion per cycle',
      );
      assert.equal(shots.notes[3].layoutToggle, false);
      console.log(`PASS differentiated transcription and AI review ${locale}`);
    }
    const captures = join(root, 'output/playwright/landing');
    const waitForApp = () =>
      win.waitForFunction(() => !!document.querySelector('.app-frame')?.contentWindow.appMotion);
    let releaseCapsule;
    const capsuleGate = new Promise((resolve) => {
      releaseCapsule = resolve;
    });
    const capsuleRoute = (route) => capsuleGate.then(() => route.continue());
    await win.route('**/capsule-preview.html?*', capsuleRoute);
    try {
      await win.goto(`${siteURL}/website/index-zh.html`, { waitUntil: 'domcontentloaded' });
      await waitForApp();
      assert.equal(await win.locator('.demo').getAttribute('data-phase'), '1');
      assert.equal(
        await win
          .locator('.app-frame')
          .evaluate(
            (frame) =>
              typeof frame.contentDocument.querySelector('iframe:not(.pair-phone)')?.contentWindow
                .capsulePreview,
          ),
        'undefined',
        'A delayed capsule does not block the desktop first frame',
      );
      await win.emulateMedia({ reducedMotion: 'reduce' });
      await win.locator('label[for="feature-capsule"]').click();
    } finally {
      releaseCapsule();
    }
    await win.waitForFunction(
      () =>
        !!document
          .querySelector('.app-frame')
          ?.contentDocument.querySelector('iframe:not(.pair-phone)')?.contentWindow.capsulePreview,
    );
    await win.waitForFunction(() => {
      const frame = document.querySelector('.app-frame');
      const capsule = frame.contentDocument.querySelector('iframe:not(.pair-phone)');
      return (
        getComputedStyle(capsule).opacity === '1' &&
        !capsule.contentDocument.querySelector('#capsule-panel').hidden &&
        capsule.getAnimations().every((animation) => animation.playState !== 'running')
      );
    });
    await win.unroute('**/capsule-preview.html?*', capsuleRoute);
    await win.emulateMedia({ reducedMotion: 'no-preference' });
    console.log('PASS desktop first frame before capsule load, paused late capsule reveal');
    for (const locale of ['zh', 'en']) {
      for (const [width, height] of [
        [320, 568],
        [390, 844],
        [768, 1024],
        [1280, 720],
        [1440, 900],
        [1920, 1080],
        [568, 320],
      ]) {
        await win.setViewportSize({ width, height });
        await loadHome(locale);
        await waitForApp();
        const pairingCopy = await win.locator('.app-frame').evaluate((frame) => {
          const dialog = frame.contentDocument.querySelector('#mobile-pair-dialog');
          return {
            description: dialog.querySelector('#mobile-pair-description').textContent,
            code: dialog.querySelector('.mobile-pair-code h3').textContent,
          };
        });
        assert.equal(pairingCopy.code, locale === 'zh' ? '配对码' : 'Pairing code');
        if (locale === 'en') {
          assert.match(pairingCopy.description, /Open Brevia on your phone/);
          assert.doesNotMatch(pairingCopy.description, /\p{Script=Han}/u);
        }
        if (locale === 'en' && width === 1440) {
          await win.waitForFunction(
            () =>
              !!document
                .querySelector('.app-frame')
                ?.contentDocument.querySelector('iframe:not(.pair-phone)')?.contentWindow
                .capsulePreview,
          );
          await win.locator('.demo').click();
          const preview = await win.locator('.app-frame').evaluate((frame) => {
            const app = frame.contentDocument;
            const capsule = app.querySelector('iframe:not(.pair-phone)').contentDocument;
            const untranslated = [];
            for (const time of [6000, 11000, 17000, 28000, 33000, 54500]) {
              frame.contentWindow.appMotion.render(time);
              for (const doc of time === 17000 ? [app, capsule] : [app]) {
                const visible = [...doc.querySelectorAll('*')].filter(
                  (el) =>
                    el.checkVisibility({ visibilityProperty: true }) &&
                    el.getBoundingClientRect().width,
                );
                for (const el of visible) {
                  const strings = [...el.childNodes]
                    .filter((n) => n.nodeType === 3)
                    .map((n) => n.textContent);
                  strings.push(
                    ...['title', 'placeholder', 'aria-label', 'data-tooltip', 'alt'].map((key) =>
                      el.getAttribute(key),
                    ),
                  );
                  untranslated.push(
                    ...strings.filter((text) => text && /\p{Script=Han}/u.test(text)),
                  );
                }
              }
            }
            return {
              untranslated,
              source: capsule.querySelector('[data-caption-text]').textContent,
              target: capsule.querySelector('.capsule-translation').textContent,
            };
          });
          assert.deepEqual(preview.untranslated, []);
          assert.match(preview.source, /^Simplifiquemos/);
          assert.match(preview.target, /^Let’s make/);
        }
        const layout = await win.evaluate(() => {
          const frame = document.querySelector('.app-frame');
          const app = frame.contentDocument;
          return {
            overflow: document.documentElement.scrollWidth > innerWidth,
            demos: document.querySelectorAll('.demo').length,
            media: app.querySelectorAll('video,img[src$=".png"]:not(#mobile-qr),img[src$=".webp"]')
              .length,
            theme: app.documentElement.dataset.theme,
            stars: document.querySelector('[data-github-stars]').textContent,
            currentStyles: !!app.querySelector('link[href$="/desktop-workspace.css"]'),
            controls: document.querySelectorAll('.motion-toggle,.demo-controls').length,
            frameWidth: frame.getBoundingClientRect().width,
            fits:
              frame.getBoundingClientRect().top >= 0 &&
              frame.getBoundingClientRect().bottom <= document.documentElement.scrollHeight + 1,
            canvas: document.querySelector('.demo-canvas').getBoundingClientRect().height,
            backend: !!frame.contentWindow.brevia,
          };
        });
        assert.equal(layout.overflow, false, `${locale}/${width}: horizontal overflow`);
        assert.equal(layout.demos, 1);
        assert.equal(layout.theme, 'light');
        assert.equal(layout.stars, '1.2K');
        assert.equal(layout.media, 0, 'Application renders live DOM, not screenshots');
        assert.equal(layout.controls, 0);
        assert.ok(
          layout.currentStyles && layout.fits && layout.canvas >= 150,
          JSON.stringify({ locale, width, height, layout }),
        );
        if (width >= 1000)
          assert.ok(layout.frameWidth >= 840 - 1, 'The laptop preview stays readable');
        assert.equal(layout.backend, false, 'Demonstration has no native backend');
        for (const platform of ['macos', 'windows', 'linux', 'ios', 'android']) {
          await win.locator(`label[for="platform-${platform}"]`).click();
          const currentWidth = await win
            .locator('.app-frame')
            .evaluate((el) => el.getBoundingClientRect().width);
          assert.ok(
            Math.abs(currentWidth - layout.frameWidth) < 1,
            `${locale}/${width}/${platform}: download changed preview size`,
          );
          if (platform === 'ios' || platform === 'android') {
            const qr = win.locator('.platform-link:visible img');
            await qr.scrollIntoViewIfNeeded();
            const box = await qr.boundingBox();
            assert.ok(
              box.y >= 0 && box.y + box.height <= height + 1,
              'QR is reachable by scrolling',
            );
          }
          assert.equal(
            await win.locator('.platform-link:visible').count(),
            ['linux', 'windows'].includes(platform) ? 2 : 1,
          );
          assert.equal(
            await win.locator('.platform-link:visible').first().getAttribute('data-platform'),
            platform,
          );
        }
        if (record && [390, 1440].includes(width)) {
          await win.evaluate(() => scrollTo(0, 0));
          await win.screenshot({ path: join(captures, `${locale}-${width}.png`), fullPage: true });
        }
      }
    }
    await win.setViewportSize({ width: 1440, height: 1100 });
    await win.clock.install();
    await loadHome('zh');
    await waitForApp();
    await win.clock.runFor(100);
    const previewFrame = await win.locator('.app-frame').elementHandle();
    assert.deepEqual(await win.locator('.feature-tabs label').allTextContents(), [
      '转写与 AI 笔记',
      '鱼骨图',
      '手机协作',
      '术语库',
      'Agent 与 MCP',
      '会议胶囊',
    ]);
    for (const [feature, phase] of [
      ['live', 1],
      ['fishbone', 3],
      ['glossary', 5],
      ['capsule', 2],
      ['agent', 4],
      ['phone', 0],
    ]) {
      await win.locator(`label[for="feature-${feature}"]`).click();
      assert.equal(await win.locator('.demo').getAttribute('data-phase'), String(phase));
      assert.ok(
        await previewFrame.evaluate((frame) => frame === document.querySelector('.app-frame')),
      );
    }
    await win.waitForFunction(
      () =>
        !!document.querySelector('.app-frame').contentDocument.querySelector('.pair-phone')
          .contentWindow.showMeetingPreview,
    );
    const pairingLayout = await win.locator('.app-frame').evaluate((frame) => {
      const doc = frame.contentDocument;
      return [32000, 33000, 35000, 38900, 32000].map((time) => {
        frame.contentWindow.appMotion.render(time);
        const phone = doc.querySelector('.dmp-phone').getBoundingClientRect();
        const desktop = doc.querySelector('.app-shell').getBoundingClientRect();
        const dialog = doc.querySelector('#mobile-pair-dialog').getBoundingClientRect();
        return {
          x: phone.x,
          gap: phone.left - desktop.right,
          dialogGap: phone.left - dialog.right,
        };
      });
    });
    assert.ok(
      pairingLayout.every((p) => p.gap >= 0 && p.dialogGap >= 0),
      'Pairing phone must stay beside the desktop and dialog',
    );
    assert.ok(
      pairingLayout.every((p) => Math.abs(p.x - pairingLayout[0].x) < 1),
      'Pairing phone must keep its position from the first frame through recording and loop reset',
    );
    const feature = await win.locator('.app-frame').evaluate((frame) => {
      const doc = frame.contentDocument;
      const capsule = doc.querySelector('iframe:not(.pair-phone)').contentDocument;
      const seek = (time) => frame.contentWindow.appMotion.render(time);
      const phoneSizes = [];
      const steps = [33000, 35000, 38900].map((time) => {
        seek(time);
        const bounds = doc.querySelector('.pair-shared-preview .dmp-phone').getBoundingClientRect();
        phoneSizes.push([bounds.width, bounds.height]);
        return doc.querySelector('.pair-scene').dataset.step;
      });
      const phoneUI =
        !!doc.querySelector('#mobile-pair-dialog[open] #mobile-qr') &&
        !!doc.querySelector('.pair-phone').contentWindow.showMeetingPreview;
      seek(37000);
      const pairedCaption =
        doc.querySelector('#transcript-scroll .segment-copy > p').textContent ===
        doc.querySelector('.pair-shared-preview [data-preview-transcript="0"]').textContent;
      const sharedPhone = !!doc.querySelector('.pair-shared-preview .dmp-phone')?.checkVisibility();
      seek(9900);
      const completeSources = [...doc.querySelectorAll('#transcript-scroll .segment')].map(
        (row) => row.querySelector('.segment-copy > p').textContent,
      );
      const translationFollowsSource = [0, 3500, 4400, 4800, 5800, 7000, 9800].every((time) => {
        seek(time);
        return [...doc.querySelectorAll('#transcript-scroll .segment')].every((row, i) => {
          const translation = row.querySelector('.translation');
          return (
            !translation ||
            translation.hidden ||
            row.hidden ||
            row.querySelector('.segment-copy > p').textContent === completeSources[i]
          );
        });
      });
      seek(200);
      const identifying = doc.querySelector('.segment-speaker').textContent;
      seek(4800);
      const recognized = doc.querySelector('.segment-speaker').textContent;
      const speakerAvatar = !!doc.querySelector('#transcript-scroll .speaker-avatar');
      const polishLabel = doc.querySelector('[data-live-polish]').textContent.trim();
      const translated = !!doc.querySelector('#transcript-scroll .translation')?.textContent;
      seek(11000);
      const aiVisible = !doc.querySelector('[data-live-notes-root] [data-ai-suggestion]').hidden;
      const currentSidebar =
        !!doc.querySelector('.sidebar-workspace-header .workspace-folder') &&
        doc.querySelector('.navigation-meeting .library-activity time')?.textContent ===
          doc.querySelector('#timer').textContent.slice(3);
      const contrast = (selector) => {
        const style = doc.defaultView.getComputedStyle(doc.querySelector(selector));
        const luminance = (color) =>
          color
            .match(/\d+/g)
            .slice(0, 3)
            .reduce((sum, channel, i) => {
              const n = Number(channel) / 255;
              return (
                sum +
                [0.2126, 0.7152, 0.0722][i] *
                  (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
              );
            }, 0);
        const a = luminance(style.color),
          b = luminance(style.backgroundColor);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      };
      const readable = ['.ai-suggestion-accept', '#pause'].every(
        (selector) => contrast(selector) >= 4.5,
      );
      const fullColor = getComputedStyle(frame.parentElement).filter === 'none';
      const metrics = doc.querySelectorAll('[data-library-metrics] > [aria-label]').length;
      const card = doc.querySelector('.ai-suggestion-card');
      seek(11017);
      const stableCard = card === doc.querySelector('.ai-suggestion-card');
      seek(17000);
      const expanded = !capsule.querySelector('#capsule-panel').hidden;
      const pauseIcon = capsule.querySelector('.capsule-pause svg');
      seek(18100);
      const stableCapsule = pauseIcon === capsule.querySelector('.capsule-pause svg');
      seek(20100);
      const topic = doc.querySelector('.cause-tree-topic');
      const hiddenTopic = topic.style.opacity === '0';
      seek(60500);
      const prompt = doc.querySelector('#glossary-prompt');
      const termEntry =
        prompt.matches(':popover-open') && prompt.querySelector('[name=name]').value === 'LLM';
      seek(63000);
      const corrected = doc.querySelector('.summary-body .glossary-mark')?.textContent;
      seek(28000);
      return {
        steps,
        pairedCaption,
        samePhoneSize: phoneSizes.every(
          ([width, height]) =>
            Math.abs(width - phoneSizes[0][0]) < 1 &&
            Math.abs(height - phoneSizes[0][1]) < 1 &&
            Math.abs(width / height - 9 / 19.5) < 0.002,
        ),
        sharedPhone,
        phoneUI,
        readable,
        fullColor,
        metrics,
        stableCard,
        stableCapsule,
        hiddenTopic,
        termEntry,
        corrected,
        identifying,
        recognized,
        speakerAvatar,
        polishLabel,
        translationFollowsSource,
        translated,
        aiVisible,
        currentSidebar,
        expanded,
        causes: !!doc.querySelector('.detail-cause-scroll'),
      };
    });
    assert.deepEqual(feature, {
      steps: ['scan', 'start', 'record'],
      pairedCaption: true,
      samePhoneSize: true,
      sharedPhone: true,
      phoneUI: true,
      readable: true,
      fullColor: true,
      metrics: 4,
      stableCard: true,
      stableCapsule: true,
      hiddenTopic: true,
      termEntry: true,
      corrected: 'LLM',
      identifying: '识别中…',
      recognized: '林晓',
      speakerAvatar: true,
      polishLabel: 'AI 润色',
      translationFollowsSource: true,
      translated: true,
      aiVisible: true,
      currentSidebar: true,
      expanded: true,
      causes: true,
    });
    await win.locator('label[for="feature-live"]').click();
    await win.clock.runFor(11000);
    assert.ok(
      await previewFrame.evaluate(
        (frame) => !frame.contentDocument.querySelector('[data-ai-suggestion]').hidden,
      ),
    );
    await win.clock.runFor(4000);
    assert.ok(await win.locator('#feature-live').isChecked());
    await win.clock.runFor(14800);
    assert.ok(await win.locator('#feature-fishbone').isChecked());
    await win.locator('label[for="feature-live"]').click();
    await win.locator('.demo').click();
    await win.clock.runFor(11000);
    assert.equal(await win.locator('.demo').getAttribute('data-phase'), '1');
    await win.locator('.demo').focus();
    await win.keyboard.press('Space');
    await win.clock.runFor(11000);
    assert.equal(await win.locator('.demo').getAttribute('data-phase'), '2');
    await win.locator('#feature-live').focus();
    await win.keyboard.press('ArrowRight');
    assert.ok(await win.locator('#feature-fishbone').isChecked());
    await win.locator('label[for="feature-agent"]').click();
    await win.clock.runFor(2300);
    const agent = win.frameLocator('.app-frame').locator('.agent-demo');
    await agent.locator('.agent-guide-copy[data-copy-state="done"]').waitFor();
    assert.equal(
      await agent.locator('.settings-navigation [aria-current=page]').innerText(),
      'Agent 与 MCP',
    );
    assert.ok(
      await previewFrame.evaluate((frame) => {
        const rect = (selector) =>
          frame.contentDocument.querySelector(selector).getBoundingClientRect();
        const toolbar = rect('.window-bar');
        const settings = rect('.agent-source');
        const navigation = rect('.agent-source .preferences-navigation');
        return (
          navigation.width > 0 &&
          navigation.right <= toolbar.left &&
          Math.abs(toolbar.left - settings.left) < 1 &&
          Math.abs(toolbar.right - settings.right) < 1
        );
      }),
      'Settings toolbar and content share the workspace beside the navigation',
    );
    const prompt = await agent.locator('.agent-guide').innerText();
    await win.clock.runFor(1200);
    assert.equal(await agent.locator('.codex-composer .agent-paste').innerText(), prompt);
    const request = await agent.locator('.codex-input-task').innerText();
    assert.match(request, /entrevista\.wav/);
    await win.clock.runFor(1600);
    assert.equal(await agent.locator('.codex-user-message').innerText(), `${prompt}\n\n${request}`);
    assert.match(await agent.locator('.agent-work code').innerText(), /SKILL\.md/);
    await win.clock.runFor(1000);
    assert.match(await agent.locator('.agent-work code').innerText(), /status --no-start/);
    await win.clock.runFor(2000);
    assert.match(
      await agent.locator('.agent-work code').innerText(),
      /transcribe.*entrevista\.wav/,
    );
    await win.clock.runFor(2200);
    assert.match(
      await agent.locator('.agent-work code').innerText(),
      /translate.*entrevista\.es\.srt/,
    );
    await win.clock.runFor(3200);
    assert.match(
      await agent.locator('.codex-code pre').innerText(),
      /00:00:04,000 --> 00:00:08,000[\s\S]*We decided to test/,
    );
    assert.deepEqual(await agent.locator('.agent-reply code').allTextContents(), [
      'entrevista.es.srt',
      'entrevista.en.srt',
    ]);
    await agent.locator('.agent-reply').waitFor();
    await win.clock.runFor(3000);
    assert.ok(await win.locator('#feature-agent').isChecked());
    await win.clock.runFor(16000);
    assert.ok(await win.locator('#feature-capsule').isChecked());
    await win.locator('label[for="feature-agent"]').click();
    await win.emulateMedia({ reducedMotion: 'reduce' });
    await win.locator('.demo.is-paused').waitFor();
    await agent.locator('.agent-reply').waitFor();
    await win.emulateMedia({ reducedMotion: 'no-preference' });
    console.log(
      'PASS default feature tabs, merged live/notes loop, Agent skill, CLI and MCP handoff',
    );
    const noScriptContext = await browser.newContext({ javaScriptEnabled: false });
    const noScript = await noScriptContext.newPage();
    await noScript.goto(`${siteURL}/website/index-en.html`);
    for (const platform of ['macos', 'windows', 'linux', 'ios', 'android']) {
      await noScript.locator(`label[for="platform-${platform}"]`).click();
      assert.equal(
        await noScript.locator('.platform-link:visible').first().getAttribute('data-platform'),
        platform,
      );
    }
    await noScriptContext.close();
    // 与 Pages 工作流使用相同的目录布局和路径替换。
    const deployed = join(temp, 'site');
    cpSync(join(root, 'website'), deployed, { recursive: true });
    cpSync(join(root, 'docs/assets'), join(deployed, 'docs/assets'), { recursive: true });
    cpSync(join(root, 'frontend'), join(deployed, 'frontend'), { recursive: true });
    for (const name of readdirSync(deployed).filter((name) => name.endsWith('.html'))) {
      const file = join(deployed, name);
      writeFileSync(
        file,
        readFileSync(file, 'utf8')
          .replaceAll('../docs/assets/', './docs/assets/')
          .replaceAll('../frontend/', './frontend/'),
      );
    }
    for (const locale of ['zh', 'en']) {
      await loadHome(locale, '__deployed__');
      const motion = await win.waitForFunction(
        () => document.querySelector('.app-frame')?.contentWindow.appMotion,
      );
      const resources = await win.evaluate(`(async () => {
          document.querySelectorAll('img').forEach(image => image.loading = 'eager');
          await Promise.all([...document.images].map(image => image.decode()));
          return [...document.querySelectorAll('[src], link[rel="stylesheet"]')].map(element => element.src || element.href);
        })()`);
      for (const url of resources)
        assert.ok((await fetch(url)).ok, `Missing deployed resource ${url}`);
      assert.ok(
        await motion.evaluate(
          (initial) => document.querySelector('.app-frame')?.contentWindow.appMotion === initial,
        ),
        'Loading deployed resources must not replace the running demo',
      );
      await motion.dispose();
    }
    // 发布脚本相对仓库根目录读取官网和 README，只在临时副本验证。
    cpSync(join(root, 'website'), join(temp, 'website'), { recursive: true });
    const readmes = [
      'README.md',
      ...readdirSync(join(root, 'docs'))
        .filter((name) => /^README\.[a-z]{2}(?:-[A-Z]{2})?\.md$/.test(name))
        .map((name) => `docs/${name}`),
    ];
    mkdirSync(join(temp, 'docs'), { recursive: true });
    for (const file of readmes) cpSync(join(root, file), join(temp, file));
    mkdirSync(join(temp, 'dist'));
    for (const name of [
      'Brevia-WebKit-9.8.7-arm64.dmg',
      'Brevia-9.8.7-x64-setup.exe',
      'Brevia-9.8.7-x64-cuda-setup.exe',
      'Brevia-9.8.7-amd64-cpu.deb',
      'Brevia-9.8.7-amd64-cuda.deb',
    ])
      writeFileSync(join(temp, 'dist', name), Buffer.alloc(100000));
    const release = spawnSync(process.execPath, [join(root, 'scripts/update-release-links.mjs')], {
      cwd: temp,
      env: { ...process.env, VERSION: 'v9.8.7' },
      encoding: 'utf8',
    });
    assert.equal(release.status, 0, release.stderr);
    for (const file of readmes) {
      const markdown = readFileSync(join(temp, file), 'utf8');
      assert.ok(markdown.includes('Brevia-WebKit-9.8.7-arm64.dmg'), file);
      assert.ok(markdown.includes('Brevia-9.8.7-x64-setup.exe'), file);
      assert.ok(!/Brevia-<version>| · `(?:arm64\.dmg|x64-setup\.exe)`/.test(markdown), file);
    }
    for (const locale of ['zh', 'en']) {
      const html = readFileSync(join(temp, `website/index-${locale}.html`), 'utf8');
      assert.ok(html.includes('Brevia-WebKit-9.8.7-arm64.dmg'));
      assert.ok(html.includes('Brevia-9.8.7-x64-setup.exe'));
      assert.ok(html.includes('>v9.8.7<'));
      assert.ok(
        html.includes('data-size="macos">0.1 MB') && html.includes('data-size="windows">0.1 MB'),
      );
    }
    // 跨语言跳转保留章节，入口页沿用语言选择；存储被禁用时也能进入主页。
    await loadHome('zh', '__deployed__', 'privacy');
    await Promise.all([
      win.waitForEvent('load'),
      win.evaluate('document.querySelector(\'[data-language="en"]\').click()'),
    ]);
    assert.ok(win.url().endsWith('index-en.html#privacy'));
    // 入口页主动跳转会取消 浏览器的初始加载，这是正常导航。
    await win
      .goto(`${siteURL}/__deployed__/index.html#notes`)
      .catch((error) => assert.match(error.message, /ERR_ABORTED|interrupted/));
    await win.waitForURL(`${siteURL}/__deployed__/index-en.html#notes`);
    cdp = await context.newCDPSession(win);
    await cdp.send('Page.enable');
    for (const [languages, expected, entry] of [
      [['zh-HK', 'en-US'], 'zh', 'index-en.html'],
      [['fr-FR', 'en-GB'], 'en', 'index-zh.html'],
      [['fr-FR', 'zh-CN'], 'zh', 'index-en.html'],
      [['es-ES'], 'en', 'index-zh.html'],
    ]) {
      const { identifier: languageScript } = await cdp.send(
        'Page.addScriptToEvaluateOnNewDocument',
        {
          source: `sessionStorage.removeItem('lang-selected'); Object.defineProperty(navigator, 'languages', {get: () => ${JSON.stringify(languages)}});`,
        },
      );
      await win
        .goto(`${siteURL}/__deployed__/${entry}?browser=${languages[0]}-${expected}#mobile`)
        .catch((error) => assert.match(error.message, /ERR_ABORTED|interrupted/));
      await win.waitForURL(
        `${siteURL}/__deployed__/index-${expected}.html?browser=${languages[0]}-${expected}#mobile`,
      );
      await cdp.send('Page.removeScriptToEvaluateOnNewDocument', {
        identifier: languageScript,
      });
    }
    console.log('PASS browser language matching and unsupported-language fallback');
    const { identifier } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source:
        "Object.defineProperty(window, 'sessionStorage', {get() { throw new DOMException('Blocked', 'SecurityError'); }});",
    });
    await win
      .goto(`${siteURL}/__deployed__/index.html#mobile`)
      .catch((error) => assert.match(error.message, /ERR_ABORTED|interrupted/));
    await win.waitForURL(/\/__deployed__\/index-(en|zh)\.html#mobile$/);
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', {
      identifier,
    });
    await cdp.detach();
    console.log('PASS language navigation, saved preference, and blocked storage');
    console.log('PASS deployed assets and release-link updates');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
process.on('exit', () => rmSync(temp, { recursive: true, force: true }));
