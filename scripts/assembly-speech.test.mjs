// Unit checks for the AssemblyAI pre-recorded speech adapter (no network, fake fetch only).
//   npx -p node@22.23.4 node --test scripts/assembly-speech.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSEMBLY_MODEL, assemblyServicesSet, assemblyBaseUrl, assemblyLanguageFields,
  assemblyRequestFields, combineWavPieces, uploadAssemblyAudio, startAssemblyJob,
  fetchAssemblyJob, deleteAssemblyJob, turnsFromAssemblyResult,
} from '../server/assemblySpeech.js';

const ENV_KEYS = ['ASSEMBLYAI_API_KEY', 'ASSEMBLYAI_BASE_URL'];
const realEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
test.after(() => {
  for (const key of ENV_KEYS) {
    if (realEnv[key] === undefined) delete process.env[key]; else process.env[key] = realEnv[key];
  }
});

async function withEnv(values, fn) {
  const saved = {};
  for (const key of Object.keys(values)) {
    saved[key] = process.env[key];
    if (values[key] === undefined) delete process.env[key]; else process.env[key] = values[key];
  }
  try {
    return await fn();
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
  }
}

const jsonResponse = (body, { ok = true, status = 200, headers = {} } = {}) => ({
  ok,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
  headers: { get: key => headers[String(key).toLowerCase()] ?? null },
});

function headerValue(headers, name) {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers || {})) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function wavChunk(id, data) {
  const head = Buffer.alloc(8);
  head.write(id, 0, 4, 'ascii');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
}

function makeWav(pcm, {
  channels = 1, sampleRate = 16000, bitsPerSample = 16, audioFormat = 1,
  extraBefore = [], extraAfter = [], omitFmt = false, omitData = false,
} = {}) {
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(audioFormat, 0);
  fmt.writeUInt16LE(channels, 2);
  fmt.writeUInt32LE(sampleRate, 4);
  fmt.writeUInt32LE(sampleRate * channels * (bitsPerSample / 8), 8);
  fmt.writeUInt16LE(channels * (bitsPerSample / 8), 12);
  fmt.writeUInt16LE(bitsPerSample, 14);
  const parts = [];
  if (!omitFmt) parts.push(wavChunk('fmt ', fmt));
  for (const extra of extraBefore) parts.push(extra);
  if (!omitData) parts.push(wavChunk('data', pcm));
  for (const extra of extraAfter) parts.push(extra);
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 4, 'ascii');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WAVE', 8, 4, 'ascii');
  return Buffer.concat([header, body]);
}

const clone = value => JSON.parse(JSON.stringify(value));

test('ASSEMBLY_MODEL is the fixed STT-3.7 model with no fallback', () => {
  assert.equal(ASSEMBLY_MODEL, 'assemblyai-stt-3-7');
});

test('assemblyServicesSet reports whether the key is set and never exposes its value', async () => {
  await withEnv({ ASSEMBLYAI_API_KEY: 'secret-assembly-value' }, () => {
    const status = assemblyServicesSet();
    assert.deepEqual(status, { assemblyai: true });
    assert.equal(JSON.stringify(status).includes('secret-assembly-value'), false);
    assert.deepEqual(Object.keys(status), ['assemblyai']);
  });
  await withEnv({ ASSEMBLYAI_API_KEY: undefined }, () => {
    assert.deepEqual(assemblyServicesSet(), { assemblyai: false });
  });
  await withEnv({ ASSEMBLYAI_API_KEY: '' }, () => {
    assert.deepEqual(assemblyServicesSet(), { assemblyai: false });
  });
  await withEnv({ ASSEMBLYAI_API_KEY: '   ' }, () => {
    assert.deepEqual(assemblyServicesSet(), { assemblyai: false });
  });
});

test('assemblyBaseUrl defaults to the AssemblyAI host and strips trailing slashes', async () => {
  await withEnv({ ASSEMBLYAI_BASE_URL: undefined }, () => {
    assert.equal(assemblyBaseUrl(), 'https://api.assemblyai.com');
  });
  await withEnv({ ASSEMBLYAI_BASE_URL: '' }, () => {
    assert.equal(assemblyBaseUrl(), 'https://api.assemblyai.com');
  });
  await withEnv({ ASSEMBLYAI_BASE_URL: '   ' }, () => {
    assert.equal(assemblyBaseUrl(), 'https://api.assemblyai.com');
  });
  await withEnv({ ASSEMBLYAI_BASE_URL: ' https://assembly.example.test/ ' }, () => {
    assert.equal(assemblyBaseUrl(), 'https://assembly.example.test');
  });
  await withEnv({ ASSEMBLYAI_BASE_URL: 'https://assembly.example.test/api///' }, () => {
    assert.equal(assemblyBaseUrl(), 'https://assembly.example.test/api');
  });
});

test('language fields map UI languages to one AssemblyAI option, never conflicting fields', () => {
  assert.equal(assemblyRequestFields, assemblyLanguageFields);
  const cases = [
    ['en-IN', { language_codes: ['hi', 'en'] }],
    ['hi-IN', { language_codes: ['hi', 'en'] }],
    ['hi', { language_codes: ['hi', 'en'] }],
    [' HI-in ', { language_codes: ['hi', 'en'] }],
    ['mr-IN', { language_codes: ['mr', 'en'] }],
    ['mr', { language_codes: ['mr', 'en'] }],
    ['ur-IN', { language_codes: ['ur', 'en'] }],
    ['ur', { language_codes: ['ur', 'en'] }],
    ['en', { language_codes: ['en'] }],
    ['auto', { language_detection: true }],
    ['', { language_detection: true }],
    [undefined, { language_detection: true }],
    ['gu-IN', { language_detection: true }],
    ['bn-IN', { language_detection: true }],
    ['ta-IN', { language_detection: true }],
    ['unknown', { language_detection: true }],
  ];
  for (const [language, expected] of cases) {
    const fields = assemblyLanguageFields(language);
    assert.deepEqual(fields, expected, `language ${String(language)}`);
    assert.equal('language_code' in fields, false);
    assert.equal('language_detection' in fields && 'language_codes' in fields, false);
  }
});

test('combineWavPieces strips per-piece headers/extra chunks and concatenates PCM into one header', () => {
  const pcm1 = Buffer.from([1, 2, 3, 4]);
  const pcm2 = Buffer.from([5, 6, 7, 8]);
  const wav1 = makeWav(pcm1, {
    extraBefore: [
      wavChunk('JUNK', Buffer.from([9, 9, 9])), // odd size + pad byte
      wavChunk('LIST', Buffer.from('INFOtest')),
    ],
  });
  const wav2 = makeWav(pcm2, { extraAfter: [wavChunk('id3 ', Buffer.from([7]))] });
  const out = combineWavPieces([wav1, wav2]);

  assert.equal(out.length, 44 + 8);
  assert.equal(out.toString('ascii', 0, 4), 'RIFF');
  assert.equal(out.readUInt32LE(4), 36 + 8);
  assert.equal(out.toString('ascii', 8, 12), 'WAVE');
  assert.equal(out.toString('ascii', 12, 16), 'fmt ');
  assert.equal(out.readUInt32LE(16), 16);
  assert.equal(out.readUInt16LE(20), 1);
  assert.equal(out.readUInt16LE(22), 1);
  assert.equal(out.readUInt32LE(24), 16000);
  assert.equal(out.readUInt32LE(28), 32000);
  assert.equal(out.readUInt16LE(32), 2);
  assert.equal(out.readUInt16LE(34), 16);
  assert.equal(out.toString('ascii', 36, 40), 'data');
  assert.equal(out.readUInt32LE(40), 8);
  assert.deepEqual(out.subarray(44), Buffer.concat([pcm1, pcm2]));

  const single = combineWavPieces([wav1]);
  assert.equal(single.length, 44 + 4);
  assert.equal(single.readUInt32LE(4), 36 + 4);
  assert.equal(single.readUInt32LE(40), 4);
  assert.deepEqual(single.subarray(44), pcm1);
});

test('combineWavPieces keeps stereo format fields from the pieces', () => {
  const piece = pcm => makeWav(pcm, { channels: 2, sampleRate: 44100, bitsPerSample: 16 });
  const out = combineWavPieces([piece(Buffer.alloc(8)), piece(Buffer.alloc(4))]);
  assert.equal(out.readUInt16LE(22), 2);
  assert.equal(out.readUInt32LE(24), 44100);
  assert.equal(out.readUInt32LE(28), 176400);
  assert.equal(out.readUInt16LE(32), 4);
  assert.equal(out.readUInt32LE(40), 12);
  assert.equal(out.length, 44 + 12);
});

test('combineWavPieces rejects malformed or empty WAV input', () => {
  const good = makeWav(Buffer.from([1, 2]));
  const badCases = [
    undefined,
    [],
    [Buffer.alloc(0)],
    [Buffer.from('RIFFxxxxWAVE')],
    [good.subarray(0, 20)],
    [makeWav(Buffer.from([1, 2]), { omitFmt: true })],
    [makeWav(Buffer.from([1, 2]), { omitData: true })],
    [makeWav(Buffer.from([1, 2]), { audioFormat: 3 })],
    [makeWav(Buffer.alloc(0))],
  ];
  const badMagic = Buffer.from(good);
  badMagic.write('AVI ', 8);
  badCases.push([badMagic]);
  const badSize = Buffer.from(good);
  badSize.writeUInt32LE(9999, 40);
  badCases.push([badSize]);

  for (const input of badCases) {
    assert.throws(() => combineWavPieces(input), err => err instanceof Error && err.code === 'BAD_WAV');
  }
});

test('combineWavPieces rejects pieces with different formats', () => {
  const base = makeWav(Buffer.from([1, 2]));
  const mismatches = [
    makeWav(Buffer.from([3, 4]), { sampleRate: 44100 }),
    makeWav(Buffer.from([3, 4]), { channels: 2 }),
    makeWav(Buffer.from([3, 4]), { bitsPerSample: 8 }),
  ];
  for (const other of mismatches) {
    assert.throws(() => combineWavPieces([base, other]), err => err instanceof Error && err.code === 'WAV_MISMATCH');
  }
  assert.equal(combineWavPieces([base]).length, 46);
});

test('uploadAssemblyAudio sends raw WAV to /v2/upload with raw key authentication', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: 'https://assembly.example.test/',
  }, async () => {
    const calls = [];
    const wav = Buffer.from('RIFF-test');
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      return jsonResponse({ upload_url: 'https://cdn.assembly.example.test/upload/1' });
    };

    const uploadedUrl = await uploadAssemblyAudio(wav, { fetchImpl });
    assert.equal(uploadedUrl, 'https://cdn.assembly.example.test/upload/1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://assembly.example.test/v2/upload');
    assert.equal(calls[0].opts.method, 'POST');
    assert.equal(headerValue(calls[0].opts.headers, 'authorization'), 'assembly-secret-key');
    assert.equal(headerValue(calls[0].opts.headers, 'content-type'), 'audio/wav');
    assert.equal(calls[0].opts.body, wav);
    assert.ok(calls[0].opts.signal instanceof AbortSignal);
  });
});

test('uploadAssemblyAudio rejects a reply without upload_url without leaking provider text', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: undefined,
  }, async () => {
    await assert.rejects(
      () => uploadAssemblyAudio(Buffer.from('x'), {
        fetchImpl: async () => jsonResponse({ error: 'secret-provider-detail assembly-secret-key' }),
      }),
      err => {
        assert.equal(err instanceof Error, true);
        assert.equal(err.code, 'BAD_RESPONSE');
        assert.equal(err.message.includes('secret-provider-detail'), false);
        assert.equal(err.message.includes('assembly-secret-key'), false);
        return true;
      },
    );
  });
});

test('startAssemblyJob uploads then submits only STT-3.7, diarization and language fields', async () => {
  assert.equal(ASSEMBLY_MODEL, 'assemblyai-stt-3-7');
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: 'https://assembly.example.test',
  }, async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      if (calls.length === 1) return jsonResponse({ upload_url: 'https://cdn.assembly.example.test/upload/abc' });
      return jsonResponse({ id: 'job_abc123', status: 'queued' });
    };

    const out = await startAssemblyJob(Buffer.from('wav-bytes'), { language: 'en-IN', fetchImpl });
    assert.deepEqual(out, { providerJobId: 'job_abc123', status: 'queued' });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://assembly.example.test/v2/upload');
    assert.equal(calls[1].url, 'https://assembly.example.test/v2/transcript');
    assert.equal(calls[1].opts.method, 'POST');
    assert.equal(headerValue(calls[1].opts.headers, 'authorization'), 'assembly-secret-key');
    assert.equal(headerValue(calls[1].opts.headers, 'content-type'), 'application/json');

    const payload = JSON.parse(calls[1].opts.body);
    assert.deepEqual(payload, {
      audio_url: 'https://cdn.assembly.example.test/upload/abc',
      speech_models: ['assemblyai-stt-3-7'],
      speaker_labels: true,
      speaker_options: { include_speaker_confidence: true },
      language_codes: ['hi', 'en'],
    });
    assert.equal('language_code' in payload, false);
    assert.equal('language_detection' in payload, false);
    for (const forbidden of ['webhook_url', 'webhooks', 'summarization', 'redact_pii', 'prompt', 'keyterms_prompt', 'speech_model']) {
      assert.equal(forbidden in payload, false, `unexpected field ${forbidden}`);
    }
  });
});

test('startAssemblyJob uses language detection for auto/unsupported and defaults status to queued', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: undefined,
  }, async () => {
    const payloads = [];
    const fetchImpl = async (url, opts) => {
      if (url.endsWith('/v2/upload')) return jsonResponse({ upload_url: 'https://cdn.assembly.example.test/upload/abc' });
      payloads.push(JSON.parse(opts.body));
      return jsonResponse({ id: 'job_auto' });
    };

    const first = await startAssemblyJob(Buffer.from('wav'), { language: 'auto', fetchImpl });
    assert.deepEqual(first, { providerJobId: 'job_auto', status: 'queued' });
    assert.deepEqual(payloads[0], {
      audio_url: 'https://cdn.assembly.example.test/upload/abc',
      speech_models: ['assemblyai-stt-3-7'],
      speaker_labels: true,
      speaker_options: { include_speaker_confidence: true },
      language_detection: true,
    });
    assert.equal('language_codes' in payloads[0], false);
    assert.equal('language_code' in payloads[0], false);

    await startAssemblyJob(Buffer.from('wav'), { language: 'gu-IN', fetchImpl });
    assert.equal(payloads[1].language_detection, true);
    assert.equal('language_codes' in payloads[1], false);
    await startAssemblyJob(Buffer.from('wav'), { language: 'mr-IN', fetchImpl });
    assert.deepEqual(payloads[2].language_codes, ['mr', 'en']);
    assert.equal('language_detection' in payloads[2], false);
  });
});

test('startAssemblyJob rejects a reply without a job id with a fixed error', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: undefined,
  }, async () => {
    const fetchImpl = async url => (url.endsWith('/v2/upload')
      ? jsonResponse({ upload_url: 'https://cdn.assembly.example.test/upload/abc' })
      : jsonResponse({ status: 'queued', error: 'secret-provider-detail assembly-secret-key' }));
    await assert.rejects(
      () => startAssemblyJob(Buffer.from('wav'), { language: 'en-IN', fetchImpl }),
      err => {
        assert.equal(err.code, 'BAD_RESPONSE');
        assert.equal(err.message.includes('secret-provider-detail'), false);
        assert.equal(err.message.includes('assembly-secret-key'), false);
        return true;
      },
    );
  });
});

test('missing or blank key fails with NOT_SET_UP before any request; delete still never throws', async () => {
  for (const value of [undefined, '', '   ']) {
    await withEnv({ ASSEMBLYAI_API_KEY: value, ASSEMBLYAI_BASE_URL: undefined }, async () => {
      let calls = 0;
      const fetchImpl = async () => {
        calls++;
        return jsonResponse({ upload_url: 'https://cdn.test/u', id: 'job_1' });
      };
      const attempts = [
        () => uploadAssemblyAudio(Buffer.from('wav'), { fetchImpl }),
        () => startAssemblyJob(Buffer.from('wav'), { fetchImpl, language: 'en-IN' }),
        () => fetchAssemblyJob('job_1', { fetchImpl }),
      ];
      for (const attempt of attempts) {
        await assert.rejects(attempt, err => {
          assert.equal(err instanceof Error, true);
          assert.equal(err.code, 'NOT_SET_UP');
          assert.equal(err.message.includes('ASSEMBLYAI_API_KEY'), false);
          return true;
        });
      }
      await deleteAssemblyJob('job_1', { fetchImpl });
      assert.equal(calls, 0);
    });
  }
});

test('fetchAssemblyJob GETs an encoded job URL and returns parsed JSON', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: 'https://assembly.example.test/',
  }, async () => {
    const calls = [];
    const body = { id: 'job/one two', status: 'completed', utterances: [{ speaker: 'A', text: 'hi' }] };
    const out = await fetchAssemblyJob('job/one two', {
      fetchImpl: async (url, opts) => {
        calls.push({ url, opts });
        return jsonResponse(body);
      },
    });
    assert.deepEqual(out, body);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://assembly.example.test/v2/transcript/job%2Fone%20two');
    assert.equal(calls[0].opts.method, 'GET');
    assert.equal(headerValue(calls[0].opts.headers, 'authorization'), 'assembly-secret-key');
    assert.equal(calls[0].opts.body, undefined);
    assert.ok(calls[0].opts.signal instanceof AbortSignal);
  });
});

test('fetchAssemblyJob rejects a malformed JSON reply with a fixed error', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: undefined,
  }, async () => {
    await assert.rejects(
      () => fetchAssemblyJob('job_1', {
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          json: async () => { throw new SyntaxError('secret-provider-html'); },
          text: async () => 'secret-provider-html',
        }),
      }),
      err => err instanceof Error && err.code === 'BAD_RESPONSE' && err.message.includes('secret-provider-html') === false,
    );
  });
});

test('provider HTTP errors are sanitized, keep status, drain body and mark 401/403 keyRefused', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: undefined,
  }, async () => {
    for (const status of [400, 401, 403, 500]) {
      let drained = false;
      await assert.rejects(
        () => fetchAssemblyJob('job_1', {
          fetchImpl: async () => ({
            ok: false,
            status,
            text: async () => {
              drained = true;
              return '{"error":"secret-provider-body assembly-secret-key"}';
            },
          }),
        }),
        err => {
          assert.equal(err instanceof Error, true);
          assert.equal(err.status, status);
          assert.equal(err.keyRefused === true, status === 401 || status === 403);
          assert.equal(err.timedOut, undefined);
          assert.equal(err.message.includes('secret-provider-body'), false);
          assert.equal(err.message.includes('assembly-secret-key'), false);
          return true;
        },
      );
      assert.equal(drained, true);
    }
  });
});

test('a stalled AssemblyAI request is aborted and marked timedOut', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: undefined,
  }, async () => {
    let calls = 0;
    const fetchImpl = (url, opts) => {
      calls++;
      assert.ok(opts.signal instanceof AbortSignal);
      return new Promise((resolve, reject) => {
        // AbortSignal.timeout's timer is unref'd; keep this fake request alive until it aborts.
        const keepAlive = setTimeout(() => {}, 1000);
        const abort = () => {
          clearTimeout(keepAlive);
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        };
        if (opts.signal.aborted) abort();
        else opts.signal.addEventListener('abort', abort, { once: true });
      });
    };
    await assert.rejects(
      () => fetchAssemblyJob('job_1', { fetchImpl, timeoutMs: 10 }),
      err => {
        assert.equal(err instanceof Error, true);
        assert.equal(err.code, 'TIMEOUT');
        assert.equal(err.timedOut, true);
        assert.equal(err.message.includes('assembly-secret-key'), false);
        return true;
      },
    );
    assert.equal(calls, 1);
  });
});

test('network failure becomes a fixed error without provider text', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: undefined,
  }, async () => {
    await assert.rejects(
      () => uploadAssemblyAudio(Buffer.from('wav'), {
        fetchImpl: async () => { throw new Error('secret socket detail assembly-secret-key'); },
      }),
      err => {
        assert.equal(err instanceof Error, true);
        assert.equal(err.message.includes('secret socket detail'), false);
        assert.equal(err.message.includes('assembly-secret-key'), false);
        return true;
      },
    );
  });
});

test('deleteAssemblyJob DELETEs the encoded id and swallows provider, network and setup errors', async () => {
  await withEnv({
    ASSEMBLYAI_API_KEY: 'assembly-secret-key',
    ASSEMBLYAI_BASE_URL: 'https://assembly.example.test/',
  }, async () => {
    const calls = [];
    await deleteAssemblyJob('job/one two', {
      fetchImpl: async (url, opts) => {
        calls.push({ url, opts });
        return { ok: true, status: 200, text: async () => '{}' };
      },
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://assembly.example.test/v2/transcript/job%2Fone%20two');
    assert.equal(calls[0].opts.method, 'DELETE');
    assert.equal(headerValue(calls[0].opts.headers, 'authorization'), 'assembly-secret-key');

    await deleteAssemblyJob('job_1', {
      fetchImpl: async () => ({ ok: false, status: 500, text: async () => 'secret provider body' }),
    });
    await deleteAssemblyJob('job_1', {
      fetchImpl: async () => { throw new Error('socket down'); },
    });
    await deleteAssemblyJob('job_1', {
      fetchImpl: () => new Promise((resolve, reject) => {
        setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), 5);
      }),
      timeoutMs: 5,
    });
    await withEnv({ ASSEMBLYAI_API_KEY: undefined }, async () => {
      let keyCalls = 0;
      await deleteAssemblyJob('job_1', {
        fetchImpl: async () => {
          keyCalls++;
          return { ok: true, status: 200, text: async () => '' };
        },
      });
      assert.equal(keyCalls, 0);
    });
  });
});

test('turnsFromAssemblyResult prefers utterances and preserves order, speaker letters, roles and optional fields', () => {
  const result = {
    utterances: [
      { speaker: 'A', text: '  Namaste  ', start: 0, end: 1234.6, speaker_confidence: 0.92 },
      { speaker: 'B', text: 'Hello doctor', start: 1300.2, end: 2400.4, speaker_confidence: 1 },
      { speaker: 'C', text: '   ', start: 2500, end: 2600, speaker_confidence: 0.5 },
      { speaker: 'z', text: 'Z wala', start: 2700, end: 2800, speaker_confidence: 0 },
      { speaker: ' 12 ', text: 'Numeric', start: 2900, end: 3000, speaker_confidence: 1.2 },
      { speaker: '  ', text: 'No speaker', start: -5, end: '4000', speaker_confidence: '0.5' },
      { speaker: null, text: 'Null speaker', start: 4100.5, end: 4200.4 },
    ],
    words: [{ speaker: 'B', text: 'should not be used', start: 0, end: 1 }],
  };
  const before = clone(result);
  assert.deepEqual(turnsFromAssemblyResult(result), [
    { id: 'turn-1', speakerId: '1', role: 'unknown', text: 'Namaste', startMs: 0, endMs: 1235, speakerConfidence: 0.92 },
    { id: 'turn-2', speakerId: '2', role: 'unknown', text: 'Hello doctor', startMs: 1300, endMs: 2400, speakerConfidence: 1 },
    { id: 'turn-3', speakerId: '26', role: 'unknown', text: 'Z wala', startMs: 2700, endMs: 2800, speakerConfidence: 0 },
    { id: 'turn-4', speakerId: '12', role: 'unknown', text: 'Numeric', startMs: 2900, endMs: 3000 },
    { id: 'turn-5', speakerId: 'unknown', role: 'unknown', text: 'No speaker' },
    { id: 'turn-6', speakerId: 'unknown', role: 'unknown', text: 'Null speaker', startMs: 4101, endMs: 4200 },
  ]);
  assert.deepEqual(result, before);
});

test('turnsFromAssemblyResult falls back to consecutive same-speaker word runs joined with spaces', () => {
  const result = {
    words: [
      { speaker: 'A', text: ' मेरा ', start: 0, end: 100.4 },
      { speaker: 'A', text: 'सिर', start: 120.6, end: 220 },
      { speaker: 'A', text: 'दर्द', start: 230, end: 300 },
      { speaker: 'b', text: 'है', start: 310, end: 400 },
      { speaker: 'B', text: '   ', start: 405, end: 406 },
      { speaker: 'A', text: ' ', start: 410, end: 420 },
      { speaker: 'A', text: 'ठीक', start: 430, end: 500 },
      { speaker: 'A', text: 'हूँ', start: 510, end: 600 },
      { speaker: 'A', text: '?', start: 610, end: 620 },
    ],
  };
  const before = clone(result);
  assert.deepEqual(turnsFromAssemblyResult(result), [
    { id: 'turn-1', speakerId: '1', role: 'unknown', text: 'मेरा सिर दर्द', startMs: 0, endMs: 300 },
    { id: 'turn-2', speakerId: '2', role: 'unknown', text: 'है', startMs: 310, endMs: 400 },
    { id: 'turn-3', speakerId: '1', role: 'unknown', text: 'ठीक हूँ ?', startMs: 430, endMs: 620 },
  ]);
  assert.deepEqual(result, before);
});

test('word fallback groups missing speakers as unknown without merging later runs', () => {
  const result = {
    utterances: [],
    words: [
      { text: 'one', start: 0, end: 10 },
      { speaker: '', text: 'two', start: 11, end: 20 },
      { speaker: 'B', text: 'three', start: 21, end: 30 },
      { speaker: '  ', text: 'four', start: 31, end: 40 },
    ],
  };
  assert.deepEqual(turnsFromAssemblyResult(result), [
    { id: 'turn-1', speakerId: 'unknown', role: 'unknown', text: 'one two', startMs: 0, endMs: 20 },
    { id: 'turn-2', speakerId: '2', role: 'unknown', text: 'three', startMs: 21, endMs: 30 },
    { id: 'turn-3', speakerId: 'unknown', role: 'unknown', text: 'four', startMs: 31, endMs: 40 },
  ]);
});

test('turnsFromAssemblyResult returns [] for empty or missing results', () => {
  assert.deepEqual(turnsFromAssemblyResult(null), []);
  assert.deepEqual(turnsFromAssemblyResult(undefined), []);
  assert.deepEqual(turnsFromAssemblyResult({}), []);
  assert.deepEqual(turnsFromAssemblyResult({ utterances: [], words: [] }), []);
  assert.deepEqual(turnsFromAssemblyResult({ utterances: [{ text: '   ' }], words: [{ text: ' ' }] }), []);
  assert.deepEqual(turnsFromAssemblyResult({
    utterances: [{ speaker: 'A', text: 'ok' }],
    words: [{ speaker: 'B', text: 'x' }],
  }), [
    { id: 'turn-1', speakerId: '1', role: 'unknown', text: 'ok' },
  ]);
});
