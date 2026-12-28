const assert = require('node:assert/strict');
const https = require('node:https');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { mock } = require('node:test');
const QRCode = require('qrcode');
const realNetworkInterfaces = os.networkInterfaces;
const interfaces = mock.method(os, 'networkInterfaces');
const { MobileServer } = require('./mobile-server');

(async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'brevia-mobile-'));
  const deliveries = [];
  const commands = [];
  let discoveryPrompts = 0;
  const options = {
    directory,
    advertise: false,
    discovered: () => discoveryPrompts++,
    port: 0,
    active: () => null,
    approve: async () => true,
    request: async (type, payload) => {
      commands.push(type);
      if (type === 'meeting.get')
        return {
          notes: 'notes from PC',
          workspace_id: null,
          segments: [{ id: 'one', text: 'private transcript', translation: 'outdated' }],
          correction: { stale_translations: ['one'] },
          summary: { data: { markdown: 'shared' }, raw_response: 'private summary' },
          audio: '/private/path',
        };
      if (type === 'mobile.library') return [];
      deliveries.push(payload);
      if (type === 'meeting.refine') return { id: payload.meeting_id, status: 'refined' };
      return { id: payload.meeting_id };
    },
  };
  let server = new MobileServer(options);
  async function call(method, route, value, token) {
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          hostname: '127.0.0.1',
          port: server.port,
          method,
          path: route,
          ca: server.identity.cert,
          checkServerIdentity: () => undefined,
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        },
        (res) => {
          const chunks = [];
          const mime = res.headers['content-type'];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            const data = Buffer.concat(chunks);
            resolve({
              status: res.statusCode,
              mime,
              body: mime === 'application/json' ? JSON.parse(data) : data,
            });
          });
          res.on('error', reject);
        },
      );
      req.on('error', reject);
      req.end(value ? JSON.stringify(value) : undefined);
    });
  }
  async function waitForTask(id, token) {
    const deadline = Date.now() + 5000;
    let task;
    do {
      task = (await call('GET', `/meetings/${id}/snapshot`, null, token)).body.task;
      if (task.state !== 'running') break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    } while (Date.now() < deadline);
    assert.equal(task.state, 'done');
  }
  try {
    await server.init();
    const ipv4 = (address, internal = false) => ({ address, internal, family: 'IPv4' });
    interfaces.mock.mockImplementation(() => ({
      VPN: [ipv4('198.18.0.1')],
      Tailscale: [ipv4('100.64.0.1')],
      'vEthernet (WSL)': [ipv4('172.24.0.1')],
      'Ethernet 2': [ipv4('169.254.10.20')],
      Ethernet: [ipv4('192.168.3.200'), { address: 'fe80::1', family: 'IPv6' }],
      'Wi-Fi': [ipv4('10.0.0.20')],
      Loopback: [ipv4('127.0.0.1', true)],
      Public: [ipv4('8.8.8.8')],
      Missing: undefined,
    }));
    assert.deepEqual(server.status().addresses, [
      `https://192.168.3.200:${server.port}`,
      `https://10.0.0.20:${server.port}`,
      `https://172.24.0.1:${server.port}`,
      `https://169.254.10.20:${server.port}`,
    ]);
    const qr = mock.method(QRCode, 'toDataURL');
    try {
      const pairing = await server.openPairing();
      const payload = JSON.parse(qr.mock.calls[0].arguments[0]);
      assert.equal(payload.address, pairing.addresses[0]);
      assert.equal(payload.address, `https://192.168.3.200:${server.port}`);
      assert.equal(payload.v, 1);
      assert.equal(payload.fingerprint, server.fingerprint);
      assert.equal(payload.secret, server.pairing.secret);
      interfaces.mock.mockImplementation(() => ({ VPN: [ipv4('198.18.0.1')] }));
      assert.deepEqual(server.status().addresses, []);
      await assert.rejects(server.openPairing(), /局域网 IPv4/);
      assert.equal(server.pairing, null);
      assert.equal(qr.mock.callCount(), 1, 'no QR code without a usable LAN address');
    } finally {
      qr.mock.restore();
      interfaces.mock.mockImplementation(realNetworkInterfaces);
      interfaces.mock.restore();
    }
    await call('GET', '/identity');
    await call('GET', '/identity');
    assert.equal(discoveryPrompts, 1);
    const oldPair = await server.openPairing();
    const pairingGate = Promise.withResolvers();
    server.serial(() => pairingGate.promise);
    const oldApproval = assert.rejects(
      server.pair({ name: 'expired', code: oldPair.pin, nonce: 'a'.repeat(32) }),
      (error) => error.status === 403,
    );
    await new Promise((resolve) => setImmediate(resolve));
    const pair = await server.openPairing();
    pairingGate.resolve();
    await oldApproval;
    assert.equal(server.devices.length, 0);
    clearInterval(server.timer);
    assert.equal((await call('GET', '/meetings')).status, 401);
    assert.equal((await call('GET', '/options')).status, 401);
    assert.equal(
      (await call('POST', '/pair', { name: 'test', code: '000000', nonce: 'a'.repeat(32) })).status,
      403,
    );
    const linked = await call('POST', '/pair', {
      name: 'test',
      code: pair.pin,
      nonce: 'a'.repeat(32),
    });
    assert.equal(linked.status, 200);
    const connectedAt = server.status().devices[0].firstConnectedAt;
    assert.ok(Number.isFinite(Date.parse(connectedAt)));
    assert.equal(server.status().devices[0].recordingCount, 0);
    assert.equal(server.status().devices[0].libraryAccess, true);
    const deviceFile = path.join(directory, 'devices.json');
    assert.equal(JSON.parse(await fs.readFile(deviceFile, 'utf8'))[0].libraryAccess, true);
    const token = linked.body.token;
    assert.equal(
      (await call('POST', '/pair', { name: 'test', code: pair.pin, nonce: 'a'.repeat(32) })).status,
      403,
    );
    const id = randomUUID();
    const session = {
      id,
      title: '移动会议',
      language: 'en',
      num_speakers: 3,
      target_language: 'zh',
      workspace_id: randomUUID(),
      refined_model_id: 'test-model',
    };
    assert.equal(
      (await call('POST', '/meetings', { ...session, num_speakers: 0 }, token)).status,
      400,
    );
    assert.equal((await call('POST', '/meetings', session, token)).status, 200);
    assert.equal(
      server.status().devices.find((d) => d.id === linked.body.deviceId).connected,
      true,
    );
    assert.equal(
      (await call('POST', `/meetings/${id}/state`, { state: 'paused' }, token)).status,
      200,
    );
    assert.equal(server.status().sessions[0].state, 'paused');
    assert.equal((await call('POST', '/meetings', session, token)).status, 200);
    assert.equal(
      (await call('GET', `/meetings/${randomUUID()}/snapshot`, null, token)).status,
      404,
    );
    const secondPair = await server.openPairing();
    // 旧版电脑审批可能仍传递已移除勾选框的 false 值。
    server.approve = async () => ({ allowed: true, libraryAccess: false });
    const second = await call('POST', '/pair', {
      name: 'other phone',
      code: secondPair.pin,
      nonce: 'b'.repeat(32),
    });
    server.approve = options.approve;
    assert.equal(second.status, 200);
    assert.equal(
      server.status().devices.find((device) => device.id === second.body.deviceId).libraryAccess,
      true,
    );
    assert.equal((await call('GET', '/meetings', null, second.body.token)).body.length, 0);
    assert.equal(
      (await call('GET', `/meetings/${id}/snapshot`, null, second.body.token)).status,
      404,
    );
    assert.equal((await call('POST', '/meetings', session, second.body.token)).status, 404);
    assert.equal(
      (
        await call(
          'POST',
          `/meetings/${id}/action`,
          { action: 'refine', request_id: randomUUID() },
          token,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await call(
          'POST',
          `/meetings/${id}/action`,
          { action: 'refine', request_id: randomUUID() },
          second.body.token,
        )
      ).status,
      404,
    );
    await server.requestStop(id);
    await server.requestStop(id);
    assert.equal(
      (await call('GET', `/meetings/${id}/snapshot`, null, token)).body.stopRequested,
      true,
    );
    assert.equal(server.sessions.get(id).ended, false); // Phone must flush and acknowledge first.
    const chunk = { seq: 0, start_sample: 0, pcm: Buffer.from([1, 0, 2, 0]).toString('base64') };
    async function acceptLateFirstChunk(meetingId, activeId) {
      const url = `/meetings/${meetingId}/chunks`;
      assert.equal((await call('PUT', url, chunk, second.body.token)).status, 404);
      assert.equal((await call('PUT', url, { ...chunk, seq: 1 }, token)).status, 409);
      for (let i = 0; i < 2; i++) {
        assert.deepEqual((await call('PUT', url, chunk, token)).body, { next: 1, samples: 2 });
      }
      const current = server.sessions.get(meetingId);
      assert.equal(current.stopRequested, true);
      assert.equal(current.finished, false);
      assert.equal((await call('POST', '/capture', { available: true }, token)).body.request, null);
      await call('POST', `/meetings/${meetingId}/end`, { count: 1, samples: 2 }, token);
      if (activeId) {
        server.active = () => ({ meeting_id: activeId });
        await server.drain();
        await server.drain();
        assert.equal(server.sessions.get(activeId).finished, true);
        assert.equal(current.processed, 0);
        server.active = options.active;
      }
      await server.drain();
      await server.drain();
      assert.equal(current.finished, true);
      assert.equal(current.processed, 1);
      assert.equal(
        (await call('PUT', url, { ...chunk, seq: 1, start_sample: 2 }, token)).status,
        409,
      );
    }
    for (const character of ['é', 'e\u0301', '👨‍👩‍👧‍👦']) {
      const note = 'a'.repeat(199) + character;
      const mark = { id: randomUUID(), sample: 0, note };
      assert.equal((await call('POST', `/meetings/${id}/marks`, mark, token)).status, 200);
      assert.deepEqual(server.sessions.get(id).marks.at(-1), mark);
      assert.equal(
        (await call('POST', `/meetings/${id}/marks`, { ...mark, note: note + 'x' }, token)).status,
        400,
      );
    }
    assert.equal(
      (await call('PUT', `/meetings/${id}/chunks`, { ...chunk, seq: 1 }, token)).status,
      409,
    );
    assert.equal((await call('PUT', `/meetings/${id}/chunks`, chunk, token)).body.next, 1);
    assert.equal((await call('PUT', `/meetings/${id}/chunks`, chunk, token)).body.next, 1);
    assert.equal(
      (await call('PUT', `/meetings/${id}/chunks`, { ...chunk, pcm: 'AAAAAA==' }, token)).status,
      409,
    );
    assert.equal(
      (await call('POST', `/meetings/${id}/end`, { count: 2, samples: 4 }, token)).status,
      409,
    );
    // Restart between durable acknowledgment and worker consumption.
    await server.disable();
    assert.equal(server.sessions.get(id).marks, undefined);
    const legacyDevices = JSON.parse(await fs.readFile(deviceFile, 'utf8'));
    legacyDevices[0].libraryAccess = false;
    delete legacyDevices[1].libraryAccess;
    await fs.writeFile(deviceFile, JSON.stringify(legacyDevices));
    server = new MobileServer(options);
    await server.init();
    const migratedDevices = legacyDevices.map((device) => ({ ...device, libraryAccess: true }));
    assert.deepEqual(server.devices, migratedDevices);
    assert.deepEqual(JSON.parse(await fs.readFile(deviceFile, 'utf8')), migratedDevices);
    await server.enable();
    clearInterval(server.timer);
    assert.equal((await call('PUT', `/meetings/${id}/chunks`, chunk, token)).body.next, 1);
    const snapshot = await call('GET', `/meetings/${id}/snapshot`, null, token);
    assert.equal(
      server.status().devices.find((d) => d.id === linked.body.deviceId).firstConnectedAt,
      connectedAt,
    );
    assert.equal(
      server.status().devices.find((d) => d.id === linked.body.deviceId).recordingCount,
      1,
    );
    assert.equal(server.sessions.get(id).state, 'paused');
    assert.equal(snapshot.body.stopRequested, true); // Stop survives desktop restart.
    assert.equal(snapshot.body.notes, 'notes from PC');
    assert.equal(snapshot.body.workspace_id, null);
    assert.equal(snapshot.body.segments[0].translation, null);
    assert.equal(snapshot.body.audio, undefined);
    assert.deepEqual(snapshot.body.summary, { data: { markdown: 'shared' } });
    assert.equal(
      (await call('POST', `/meetings/${id}/end`, { count: 1, samples: 2 }, token)).status,
      200,
    );
    await server.drain();
    await server.drain();
    assert.equal(deliveries.filter((v) => v.action === 'chunk').length, 1);
    const start = deliveries.find((v) => v.action === 'start');
    assert.equal(start.workspace_id, session.workspace_id);
    assert.equal(start.target_language, 'zh');
    assert.equal(start.num_speakers, 3);
    assert.equal(start.refined_model_id, 'test-model');
    assert.deepEqual(start.tags, ['手机录音']);
    assert.equal(server.sessions.get(id).finished, true);
    assert.equal(server.pendingSessions.size, 0);
    const readMarks = async (meetingId) =>
      (await call('GET', `/meetings/${meetingId}/snapshot`, null, token)).body.marks;
    assert.equal(server.sessions.get(id).marks, undefined);
    assert.equal(snapshot.body.marks.length, 3);
    assert.deepEqual(await readMarks(id), snapshot.body.marks);
    const lateMark = { id: randomUUID(), sample: 1, note: '补传' };
    const postMark = (meetingId, mark) => call('POST', `/meetings/${meetingId}/marks`, mark, token);
    const concurrent = { ...lateMark, id: randomUUID(), note: '并发补传' };
    const marks = [...snapshot.body.marks, lateMark, concurrent];
    const checkHistory = async () => {
      const saved = await readMarks(id);
      assert.deepEqual(new Set(saved), new Set(marks));
      assert.equal(saved.length, marks.length);
      assert.equal(server.sessions.get(id).marks, undefined);
    };
    const responses = await Promise.all([
      postMark(id, lateMark),
      postMark(id, concurrent),
      postMark(id, lateMark),
    ]);
    assert.ok(responses.every((r) => r.status === 200));
    await checkHistory();
    assert.deepEqual(
      new Set((await call('POST', '/meetings', session, token)).body.marks),
      new Set(marks),
    );
    const task = { action: 'refine', request_id: randomUUID() };
    assert.equal((await call('POST', `/meetings/${id}/action`, task, token)).status, 200);
    await waitForTask(id, token);
    await call('POST', `/meetings/${id}/action`, task, token);
    assert.equal(commands.filter((c) => c === 'meeting.refine').length, 1);
    assert.equal(
      (
        await call(
          'POST',
          `/meetings/${id}/action`,
          {
            action: 'translate',
            request_id: randomUUID(),
            target_language: 'invalid',
            consent: true,
          },
          token,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await call(
          'POST',
          `/meetings/${id}/action`,
          { action: 'translate', request_id: randomUUID(), target_language: 'en', consent: false },
          token,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await call(
          'POST',
          `/meetings/${id}/action`,
          { action: 'translate', request_id: randomUUID(), target_language: 'en', consent: true },
          token,
        )
      ).status,
      200,
    );
    await waitForTask(id, token);
    assert.equal(commands.filter((c) => c === 'mobile.translate').length, 1);
    assert.equal(
      (
        await call(
          'POST',
          `/meetings/${id}/action`,
          { action: 'workspace', workspace_id: null },
          token,
        )
      ).status,
      200,
    );
    assert.equal(server.sessions.get(id).workspace_id, null);
    await checkHistory();
    const manifest = path.join(directory, id, 'session.json');
    await fs.rename(manifest, manifest + '.unavailable');
    try {
      // 补传时如暂时无法读到原清单，不允许用空重点覆盖历史。
      assert.equal((await postMark(id, { ...lateMark, id: randomUUID() })).status, 404);
      await assert.rejects(fs.stat(manifest), { code: 'ENOENT' });
    } finally {
      await fs.rename(manifest + '.unavailable', manifest);
    }
    await server.disable();
    server = new MobileServer(options);
    await server.init();
    assert.equal(server.sessions.get(id).marks, undefined);
    await server.enable();
    clearInterval(server.timer);
    await checkHistory();
    // 桌面发起的会议只向选定手机下发采集指令，不回传逐字稿或笔记。
    await assert.rejects(server.startCapture(linked.body.deviceId, session), /打开 Brevia/);
    assert.equal((await call('POST', '/capture', { available: true })).status, 401);
    assert.equal((await call('POST', '/capture', { available: true }, token)).body.request, null);
    assert.equal(server.status().devices[0].captureReady, true);
    // 只有所选手机试音，电平不能跨设备或在租约过期后继续显示。
    assert.equal(server.previewCapture(linked.body.deviceId).level, null);
    const preview = await call('POST', '/capture', { available: true, level: 0.4 }, token);
    assert.equal(preview.body.preview, true);
    assert.equal(server.previewCapture(linked.body.deviceId).level, 0.4);
    assert.equal(
      (await call('POST', '/capture', { available: true, level: 0.9 }, second.body.token)).body
        .preview,
      false,
    );
    assert.equal(server.previewCapture(linked.body.deviceId).level, 0.4);
    assert.equal(
      (await call('POST', '/capture', { available: true, level: 2 }, token)).status,
      400,
    );
    server.captureLevels.get(linked.body.deviceId).at = Date.now() - 1001;
    assert.equal(server.previewCapture(linked.body.deviceId).level, null);
    server.capturePreview.expires = Date.now() - 1;
    assert.equal((await call('POST', '/capture', { available: true }, token)).body.preview, false);
    server.previewCapture(linked.body.deviceId);
    const captured = await server.startCapture(linked.body.deviceId, session);
    const captureId = captured.id;
    assert.notEqual(captureId, id);
    await assert.rejects(server.startCapture(linked.body.deviceId, session), /未完成/);
    const instruction = (await call('POST', '/capture', { available: true }, token)).body.request;
    assert.equal(instruction.id, captureId);
    assert.equal(instruction.refined_model_id, session.refined_model_id);
    assert.equal(instruction.desktopCapture, true);
    assert.equal((await call('POST', '/capture', { available: true }, token)).body.preview, false);
    server.previewCapture(null);
    assert.equal(
      (await call('POST', '/capture', { available: true }, second.body.token)).body.request,
      null,
    );
    assert.equal(
      (await call('GET', `/meetings/${captureId}/snapshot`, null, second.body.token)).status,
      404,
    );
    assert.equal(
      (await call('POST', '/meetings', { ...session, id: captureId }, token)).status,
      200,
    );
    await call('POST', `/meetings/${captureId}/state`, { state: 'recording' }, token);
    assert.equal((await call('POST', '/capture', { available: true }, token)).body.request, null);
    await server.pauseCapture(captureId, true);
    let captureSnapshot = (await call('GET', `/meetings/${captureId}/snapshot`, null, token)).body;
    assert.equal(captureSnapshot.desiredState, 'paused');
    assert.equal(captureSnapshot.controlVersion, 1);
    assert.equal(captureSnapshot.notes, '');
    assert.deepEqual(captureSnapshot.segments, []);
    assert.equal(captureSnapshot.summary, null);
    assert.equal((await call('POST', `/meetings/${captureId}/action`, task, token)).status, 403);
    await server.pauseCapture(captureId, false);
    captureSnapshot = (await call('GET', `/meetings/${captureId}/snapshot`, null, token)).body;
    assert.equal(captureSnapshot.controlVersion, 2);
    assert.equal(captureSnapshot.desiredState, 'recording');
    await call('PUT', `/meetings/${captureId}/chunks`, chunk, token);
    await server.requestStop(captureId);
    await assert.rejects(server.pauseCapture(captureId, true), /不可控制/);
    await call('POST', `/meetings/${captureId}/end`, { count: 1, samples: 2 }, token);
    await server.drain();
    await server.drain();
    assert.equal(server.sessions.get(captureId).finished, true);
    assert.equal(
      deliveries.find((v) => v.meeting_id === captureId && v.action === 'start').desktop_capture,
      true,
    );
    const expired = await server.startCapture(linked.body.deviceId, session);
    server.sessions.get(expired.id).captureExpires = Date.now() - 1;
    assert.equal((await call('POST', '/capture', { available: true }, token)).body.request, null);
    await server.drain();
    assert.equal(server.sessions.get(expired.id).finished, true);
    assert.equal(server.sessions.get(expired.id).stopRequested, true);
    // A 在开始确认前超时。B 已占用录音线程时 A 才带着音频回来，B 应先收尾。
    const newer = await server.startCapture(linked.body.deviceId, session);
    await call('POST', `/meetings/${newer.id}/state`, { state: 'recording' }, token);
    await call('PUT', `/meetings/${newer.id}/chunks`, chunk, token);
    await call('POST', `/meetings/${newer.id}/end`, { count: 1, samples: 2 }, token);
    await acceptLateFirstChunk(expired.id, newer.id);
    // 首条 recording 状态丢失后，手机可能先发来系统中断，再补传已有录音。
    async function interruptBeforeConfirmation() {
      const { id } = await server.startCapture(linked.body.deviceId, session);
      const response = await call('POST', `/meetings/${id}/state`, { state: 'interrupted' }, token);
      assert.equal(response.status, 200);
      await server.drain();
      const { body } = await call('GET', `/meetings/${id}/snapshot`, null, token);
      assert.equal(body.stopRequested, true);
      assert.equal(body.received, false);
      assert.equal(body.finished, true);
      await call('POST', `/meetings/${id}/state`, { state: 'ended' }, token);
      return id;
    }
    await acceptLateFirstChunk(await interruptBeforeConfirmation());
    const interruptedId = await interruptBeforeConfirmation();
    async function reportLateFailure(id) {
      await call(
        'POST',
        `/meetings/${id}/state`,
        { state: 'interrupted', error: 'microphone denied' },
        token,
      );
      assert.equal((await call('PUT', `/meetings/${id}/chunks`, chunk, token)).status, 409);
    }
    const lateFailure = await server.startCapture(linked.body.deviceId, session);
    server.sessions.get(lateFailure.id).captureExpires = Date.now() - 1;
    await server.drain();
    await reportLateFailure(lateFailure.id);
    const failedCapture = await server.startCapture(linked.body.deviceId, session);
    await call(
      'POST',
      `/meetings/${failedCapture.id}/state`,
      { state: 'interrupted', error: 'microphone denied' },
      token,
    );
    await server.drain();
    assert.equal(server.sessions.get(failedCapture.id).finished, true);
    // 即使未先收到 /state，手机主动确认的 /end 也不能在重启后重新开放。
    const acknowledged = await server.startCapture(linked.body.deviceId, session);
    await call('POST', `/meetings/${acknowledged.id}/end`, { count: 0, samples: 0 }, token);
    await server.drain();
    const cancelled = await server.startCapture(linked.body.deviceId, session);
    await server.requestStop(cancelled.id);
    assert.equal((await call('POST', '/capture', { available: true }, token)).body.request, null);
    await server.finishReceived(cancelled.id);
    await server.drain();
    // 旧版超时清单缺少 closedOnDesktop，与手机明确提交 /end 的空会话区分。
    await server.save({ ...server.sessions.get(cancelled.id), closedOnDesktop: undefined });
    await call('POST', '/capture', { available: false }, token);
    await assert.rejects(server.startCapture(linked.body.deviceId, session), /打开 Brevia/);
    await call('POST', '/capture', { available: true }, token);
    const interruptedStart = await server.startCapture(linked.body.deviceId, session);
    await server.disable();
    server = new MobileServer(options);
    await server.init();
    await server.enable();
    clearInterval(server.timer);
    assert.equal((await call('POST', '/capture', { available: true }, token)).body.request, null);
    await server.drain();
    assert.equal(server.sessions.get(interruptedStart.id).finished, true);
    await call('POST', `/meetings/${interruptedStart.id}/state`, { state: 'interrupted' }, token);
    await acceptLateFirstChunk(interruptedStart.id);
    await acceptLateFirstChunk(interruptedId);
    await acceptLateFirstChunk(cancelled.id);
    assert.equal(
      (await call('PUT', `/meetings/${failedCapture.id}/chunks`, chunk, token)).status,
      409,
    );
    assert.equal(
      (await call('PUT', `/meetings/${lateFailure.id}/chunks`, chunk, token)).status,
      409,
    );
    await call('POST', '/capture', { available: true }, token);
    const restartFailure = await server.startCapture(linked.body.deviceId, session);
    await server.disable();
    server = new MobileServer(options);
    await server.init();
    await server.enable();
    clearInterval(server.timer);
    await server.drain();
    await reportLateFailure(restartFailure.id);
    assert.equal(
      (await call('PUT', `/meetings/${acknowledged.id}/chunks`, chunk, token)).status,
      409,
    );
    const resumedId = randomUUID();
    await call('POST', '/meetings', { ...session, id: resumedId }, token);
    await call('PUT', `/meetings/${resumedId}/chunks`, chunk, token);
    await postMark(resumedId, lateMark);
    await server.finishReceived(resumedId);
    await server.drain();
    await server.drain();
    assert.equal(server.sessions.get(resumedId).finished, true);
    const tail = { ...chunk, seq: 1, start_sample: 2 };
    assert.equal((await call('PUT', `/meetings/${resumedId}/chunks`, tail, token)).status, 200);
    assert.equal(server.sessions.get(resumedId).finished, false);
    assert.ok(server.pendingSessions.has(resumedId));
    assert.deepEqual(await readMarks(resumedId), [lateMark]);
    await postMark(resumedId, concurrent);
    await call('POST', `/meetings/${resumedId}/end`, { count: 2, samples: 4 }, token);
    await server.drain();
    await server.drain();
    assert.equal(server.sessions.get(resumedId).finished, true);
    assert.equal(server.sessions.get(resumedId).marks, undefined);
    assert.deepEqual(await readMarks(resumedId), [lateMark, concurrent]);
    // 后端删除的标记必须覆盖内存缓存，离线客户端不能重建会议。
    await server.save({
      id: resumedId,
      owner: linked.body.deviceId,
      deleted: true,
      finished: true,
    });
    await server.refreshDeleted();
    assert.equal(
      (await call('POST', '/meetings', { ...session, id: resumedId }, token)).status,
      410,
    );
    assert.equal((await call('GET', `/meetings/${resumedId}/snapshot`, null, token)).status, 410);
    assert.equal(
      server.status().sessions.some((s) => s.id === resumedId),
      false,
    );
    // 信任即允许访问电脑会议，但不能访问另一台手机私有的录音会话。
    const sharedMeeting = {
      id: randomUUID(),
      title: 'Desktop',
      status: 'ready',
      notes: 'Desktop notes',
      summary: { data: { markdown: 'Summary' }, raw_response: 'private' },
      audio: { playback: { mix: '/private/mix.wav' } },
      current_segments: [{ id: 'current', text: 'Speech', translation: 'obsolete' }],
      segments: [{ id: 'old', text: 'Retired' }],
      correction: { stale_translations: ['current'] },
    };
    const sample = Buffer.from([1, 2, 3, 4]);
    const samplePath = path.join(directory, 'export');
    await fs.writeFile(samplePath, sample);
    let summaries = 0;
    let summaryResult = { saved: true };
    let finishSummary;
    const sharedRequest = async (type, payload) => {
      if (type === 'mobile.library') return [sharedMeeting, { id: captureId }, { id }];
      if (type === 'meeting.get') return { ...sharedMeeting, id: payload.meeting_id };
      if (type === 'meeting.update') {
        assert.equal(payload.meeting_id, sharedMeeting.id);
        if (payload.expected_notes !== sharedMeeting.notes)
          throw Error('电脑笔记已更新，请重新核对。');
        Object.assign(sharedMeeting, payload.updates);
        return sharedMeeting;
      }
      if (type === 'mobile.proposal.status') return null;
      if (type === 'mobile.summary') {
        summaries++;
        return finishSummary ? finishSummary.promise : summaryResult;
      }
      if (type === 'meeting.refine') return { ...sharedMeeting, status: 'ready' };
      if (type === 'mobile.audio.open') return fs.open(samplePath, 'r');
      if (type === 'mobile.document.open') {
        assert.deepEqual(payload, {
          meeting_id: sharedMeeting.id,
          content: 'mynotes',
          format: 'docx',
        });
        return fs.open(samplePath, 'r');
      }
      return options.request(type, payload);
    };
    server.request = sharedRequest;
    const sharedPath = '/desktop-meetings/' + sharedMeeting.id;
    const getShared = (suffix, as = token) => call('GET', sharedPath + suffix, null, as);
    assert.deepEqual(
      (await call('GET', '/desktop-meetings', null, token)).body.map((row) => row.id),
      [sharedMeeting.id, captureId],
    );
    assert.equal((await call('GET', sharedPath + '/snapshot')).status, 401);
    assert.equal((await getShared('/audio')).status, 200);
    assert.equal((await getShared('/document/mynotes/docx')).status, 200);
    assert.equal(
      (await call('GET', '/desktop-meetings/' + captureId + '/snapshot', null, token)).status,
      200,
    );
    await server.setLibraryAccess(linked.body.deviceId, true);
    assert.equal((await getShared('/snapshot', second.body.token)).status, 200);
    assert.deepEqual(
      (await call('GET', '/desktop-meetings', null, second.body.token)).body.map((row) => row.id),
      [sharedMeeting.id],
    );
    for (const privateId of [id, captureId])
      assert.equal(
        (await call('GET', `/desktop-meetings/${privateId}/snapshot`, null, second.body.token))
          .status,
        404,
      );
    const sharedSnapshot = (await getShared('/snapshot')).body;
    assert.equal(sharedSnapshot.notes, sharedMeeting.notes);
    assert.equal(sharedSnapshot.segments[0].id, 'current');
    assert.equal(sharedSnapshot.segments[0].translation, null);
    assert.equal(sharedSnapshot.summary.raw_response, undefined);
    assert.equal(sharedSnapshot.audio, undefined);
    assert.match(sharedSnapshot.revision, /^[a-f0-9]{64}$/);
    const desktopNotes = (await getShared('/notes')).body;
    assert.equal(desktopNotes.notes, sharedSnapshot.notes);
    assert.equal(desktopNotes.revision, sharedSnapshot.revision);
    const pushNotes = (notes, base_revision, as = token, target = sharedPath) =>
      call('POST', target + '/notes', { notes, base_revision }, as);
    assert.equal(
      (
        await pushNotes(
          'Forbidden',
          desktopNotes.revision,
          second.body.token,
          '/desktop-meetings/' + id,
        )
      ).status,
      404,
    );
    assert.equal((await pushNotes('Phone edit', desktopNotes.revision)).status, 200);
    assert.equal((await pushNotes('Phone edit', desktopNotes.revision)).status, 200);
    assert.equal((await pushNotes('Stale overwrite', desktopNotes.revision)).status, 409);
    assert.equal((await getShared('/snapshot')).body.notes, 'Phone edit');

    assert.equal(sharedSnapshot.has_audio, true);
    assert.deepEqual((await getShared('/audio')).body, sample);
    const doc = await getShared('/document/mynotes/docx');
    assert.match(doc.mime, /wordprocessingml/);
    assert.deepEqual(doc.body, sample);
    assert.equal((await getShared('/document/mynotes/html')).status, 404);
    const summary = { action: 'summary', request_id: randomUUID(), consent: true };
    sharedMeeting.status = 'recording';
    assert.equal((await getShared('/snapshot')).body.state, 'recording');
    assert.equal((await call('POST', sharedPath + '/action', summary, token)).status, 409);
    sharedMeeting.status = 'ready';
    assert.equal(
      (await call('POST', sharedPath + '/action', { ...summary, consent: false }, token)).status,
      400,
    );
    const waitForSummary = new Promise((resolve) => {
      finishSummary = { resolve };
    });
    finishSummary.promise = waitForSummary;
    assert.equal(
      (await call('POST', sharedPath + '/action', summary, token)).body.task.state,
      'running',
    );
    server.updateSummaryProgress({ meeting_id: sharedMeeting.id, completed: 37, total: 100 });
    server.updateSummaryProgress({ meeting_id: sharedMeeting.id, completed: 10, total: 100 });
    assert.equal((await getShared('/snapshot')).body.task.progress, 0.37);
    finishSummary.resolve(summaryResult);
    finishSummary = null;
    for (let i = 0; i < 20; i++) {
      if ((await getShared('/snapshot')).body.task.state === 'done') break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await server.queue;
    assert.equal(
      (await call('POST', sharedPath + '/action', summary, token)).body.task.state,
      'done',
    );
    assert.equal(summaries, 1);
    summaryResult = { cancelled: true };
    for (const action of ['summary', 'refine']) {
      const input = { action, request_id: randomUUID(), consent: true };
      assert.equal(
        (await call('POST', sharedPath + '/action', input, token)).body.task.state,
        'running',
      );
      await server.queue;
      const failed = (await getShared('/snapshot')).body.task;
      assert.equal(failed.state, 'failed');
      assert.equal(failed.error, '电脑已取消任务，请重试');
      assert.deepEqual(
        (await call('POST', sharedPath + '/action', input, token)).body.task,
        failed,
      );
    }
    assert.equal(summaries, 2);
    assert.equal(
      (
        await call(
          'POST',
          sharedPath + '/images',
          { mime_type: 'image/png', base64: 'QUJD' },
          token,
        )
      ).status,
      400,
    );
    const forgottenBefore = commands.filter((type) => type === 'mobile.proposal.forget').length;
    const access = await server.setLibraryAccess(linked.body.deviceId, false);
    assert.equal(
      access.devices.find((device) => device.id === linked.body.deviceId).libraryAccess,
      true,
    );
    assert.equal(
      commands.filter((type) => type === 'mobile.proposal.forget').length,
      forgottenBefore,
    );
    assert.equal((await getShared('/snapshot')).status, 200);
    assert.equal((await getShared('/audio')).status, 200);
    assert.equal(
      (await call('GET', '/desktop-meetings/' + id + '/snapshot', null, token)).status,
      200,
    );
    // 兼容入口不能让重启前后的访问权限不一致。
    await server.disable();
    server = new MobileServer(options);
    await server.init();
    server.request = sharedRequest;
    await server.enable();
    clearInterval(server.timer);
    assert.equal((await getShared('/snapshot')).status, 200);
    assert.equal((await getShared('/audio')).status, 200);
    assert.equal(
      server.status().devices.find((device) => device.id === linked.body.deviceId).libraryAccess,
      true,
    );
    const gate = Promise.withResolvers();
    server.serial(() => gate.promise);
    const revoking = server.revoke(linked.body.deviceId);
    const post = (url, payload, beforeBody) =>
      server.route({
        method: 'POST',
        url,
        headers: { authorization: 'Bearer ' + token },
        async *[Symbol.asyncIterator]() {
          await beforeBody;
          yield Buffer.from(JSON.stringify(payload));
        },
      });
    const newId = randomUUID();
    const captureDenied = assert.rejects(
      post('/capture', { available: true }, revoking),
      (error) => error.status === 401,
    );
    const createDenied = assert.rejects(
      post('/meetings', { ...session, id: newId }),
      (error) => error.status === 401,
    );
    server.request = async (...args) => {
      if (args[0] === 'meeting.get') await revoking;
      return sharedRequest(...args);
    };
    const snapshotDenied = assert.rejects(
      server.route({
        method: 'GET',
        url: `/meetings/${id}/snapshot`,
        headers: { authorization: 'Bearer ' + token },
      }),
      (error) => error.status === 404,
    );
    await new Promise((resolve) => setImmediate(resolve));
    gate.resolve();
    await Promise.all([captureDenied, createDenied, snapshotDenied]);
    server.request = sharedRequest;
    assert.equal(server.sessions.has(newId), false);
    assert.equal(server.captureReady.has(linked.body.deviceId), false);
    assert.equal(server.lastSeen.has(linked.body.deviceId), false);
    assert.equal((await call('GET', '/meetings', null, token)).status, 401);
    assert.equal((await getShared('/snapshot')).status, 401);
    assert.equal((await getShared('/audio')).status, 401);
    assert.equal(server.canAccess(linked.body.deviceId, sharedMeeting.id), false);
    await assert.rejects(server.setLibraryAccess(linked.body.deviceId, false), /设备不存在/);
    assert.equal((await getShared('/snapshot', second.body.token)).status, 200);

    // 离线录音先交付，再由桌面导入；录音繁忙、断线和重启都不要求手机等待转写。
    let activeImportMeeting = { meeting_id: 'desktop-recording' };
    const importCalls = [];
    let releaseRefinement;
    let refinementResult = { status: 'refined' };
    server.active = () => activeImportMeeting;
    const importRequest = async (type, payload) => {
      importCalls.push(type);
      if (type === 'meeting.refine') {
        await new Promise((resolve) => {
          releaseRefinement = resolve;
        });
        return refinementResult;
      }
      return { id: payload.meeting_id, status: 'ready' };
    };
    server.request = importRequest;
    const importedId = randomUUID();
    assert.equal(
      (
        await call(
          'POST',
          '/meetings',
          { id: importedId, title: '离线录音', transfer_mode: 'import' },
          second.body.token,
        )
      ).status,
      200,
    );
    await call(
      'PUT',
      `/meetings/${importedId}/chunks`,
      { seq: 0, start_sample: 0, pcm: 'AQACAA==' },
      second.body.token,
    );
    await server.drain();
    assert.equal(importCalls.includes('mobile.apply'), false);
    const receipt = await call(
      'POST',
      `/meetings/${importedId}/end`,
      { count: 1, samples: 2 },
      second.body.token,
    );
    assert.equal(receipt.body.received, true);
    assert.equal(receipt.body.task.state, 'queued');
    await server.drainImport();
    assert.equal(importCalls.includes('mobile.import'), false);
    clearTimeout(server.importTimer);
    server.importTimer = null;
    await server.disable();
    activeImportMeeting = null;
    const imported = server.drainImport();
    while (!releaseRefinement) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(server.sessions.get(importedId).finished, true);
    assert.equal(server.sessions.get(importedId).task.state, 'running');
    releaseRefinement();
    await imported;
    assert.equal(server.sessions.get(importedId).task.state, 'done');
    assert.deepEqual(
      importCalls.filter((type) => ['mobile.import', 'meeting.refine'].includes(type)),
      ['mobile.import', 'meeting.refine'],
    );

    const interrupted = {
      ...server.sessions.get(importedId),
      task: { ...server.sessions.get(importedId).task, state: 'running' },
    };
    await server.save(interrupted);
    server = new MobileServer({ ...options, request: importRequest });
    await server.init();
    clearTimeout(server.importTimer);
    server.importTimer = null;
    assert.equal(server.server, undefined);
    assert.equal(server.sessions.get(importedId).task.state, 'queued');
    releaseRefinement = null;
    refinementResult = { status: 'ready' };
    const cancelledImport = server.drainImport();
    while (!releaseRefinement) await new Promise((resolve) => setImmediate(resolve));
    releaseRefinement();
    await cancelledImport;
    assert.equal(server.sessions.get(importedId).task.state, 'failed');
    const beforeRetry = importCalls.length;
    await server.drainImport();
    assert.equal(importCalls.length, beforeRetry, 'cancelled work is not silently retried');
    const manualTaskId = randomUUID();
    server.active = () => ({ meeting_id: 'other' });
    server.request = async () => {
      throw new Error('Background processing failed');
    };
    await server.startTask(manualTaskId, {
      action: 'summary',
      request_id: randomUUID(),
      consent: true,
    });
    while (server.desktopTasks[manualTaskId].state === 'running')
      await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      server.desktopTasks[manualTaskId].state,
      'failed',
      'manual failures have no queue consumer and must remain retryable',
    );
    await server.saveTask(importedId, { ...server.sessions.get(importedId).task, state: 'queued' });
    let importerBlocked = false;
    server.active = () => importerBlocked;
    server.request = async () => {
      importerBlocked = true;
      throw new Error('Desktop is moving data');
    };
    await server.drainImport();
    assert.equal(
      server.sessions.get(importedId).task.state,
      'queued',
      'automatic imports remain queued when desktop operations temporarily block them',
    );
    clearTimeout(server.importTimer);
    server.importTimer = null;
    console.log(
      'mobile server: TLS pairing, authorization, durable retry, conflict detection and finalization passed',
    );
  } finally {
    await server.disable();
    await fs.rm(directory, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
