

export async function transcribeAudioWithGroq(audioBuffer, mimeType = 'audio/webm', language = null) {
  const groqApiKey = process.env.GROQ_API_KEY || '';
  if (!groqApiKey) {
    throw new Error('GROQ_API_KEY is not configured in environment variables.');
  }
  
  // Use native Node 18+ Blob & FormData
  const formData = new FormData();
  const cleanMime = (mimeType || 'audio/webm').split(';')[0];
  const ext = cleanMime.includes('mp4') ? 'mp4' : (cleanMime.includes('ogg') ? 'ogg' : 'webm');
  const audioBlob = new Blob([audioBuffer], { type: cleanMime });
  formData.append('file', audioBlob, `consultation.${ext}`);
  formData.append('model', 'whisper-large-v3');
  formData.append('temperature', '0');
  formData.append('response_format', 'json');

  if (language && language !== 'auto') {
    const langCode = language.startsWith('hi') ? 'hi' : (language.startsWith('mr') ? 'mr' : 'en');
    formData.append('language', langCode);
  }

  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${groqApiKey}`
    },
    body: formData,
    signal: AbortSignal.timeout(120000)
  });

  if (!response.ok) {
    throw new Error(`Audio transcription service returned HTTP ${response.status}. Please retry.`);
  }

  const data = await response.json();
  return data.text || '';
}
