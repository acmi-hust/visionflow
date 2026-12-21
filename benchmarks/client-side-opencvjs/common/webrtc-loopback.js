// ============================================================================
// webrtc-loopback.js — DÙNG CHUNG: mô phỏng tải của 1 cuộc gọi WebRTC trong cùng
// trang (2 RTCPeerConnection nối với nhau, encode + decode thật, không cần mạng).
// Mục đích: đo AI có làm tụt FPS cuộc gọi không, và ngược lại.
// Đo thêm băng thông cuộc gọi (kênh 'rtc') + lý do giới hạn chất lượng (cpu/bandwidth).
// ============================================================================

export async function startLoopback({ stream, container, rec, maxBitrateKbps = 1500 }) {
  const pc1 = new RTCPeerConnection();
  const pc2 = new RTCPeerConnection();
  pc1.onicecandidate = (e) => e.candidate && pc2.addIceCandidate(e.candidate).catch(() => {});
  pc2.onicecandidate = (e) => e.candidate && pc1.addIceCandidate(e.candidate).catch(() => {});

  const remote = document.createElement('video');
  remote.muted = true; remote.playsInline = true; remote.autoplay = true;
  remote.className = 'bench-remote';
  container.appendChild(remote);
  pc2.ontrack = (e) => { remote.srcObject = e.streams[0]; remote.play().catch(() => {}); };

  for (const t of stream.getVideoTracks()) {
    const sender = pc1.addTrack(t, stream);
    try {
      const p = sender.getParameters();
      p.encodings = p.encodings?.length ? p.encodings : [{}];
      p.encodings[0].maxBitrate = maxBitrateKbps * 1000;
      await sender.setParameters(p);
    } catch {}
  }
  const offer = await pc1.createOffer();
  await pc1.setLocalDescription(offer);
  await pc2.setRemoteDescription(offer);
  const answer = await pc2.createAnswer();
  await pc2.setLocalDescription(answer);
  await pc1.setRemoteDescription(answer);

  let last = null;
  let lastReason = null;
  const probe = async () => {
    const out = {};
    let bytesSent = 0, bytesRecv = 0, framesEncoded = 0, encodeTime = 0, framesDecoded = 0, decodeTime = 0;
    (await pc1.getStats()).forEach((r) => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') {
        bytesSent += r.bytesSent || 0;
        framesEncoded += r.framesEncoded || 0;
        encodeTime += r.totalEncodeTime || 0;
        if (r.framesPerSecond != null) out.rtc_send_fps = r.framesPerSecond;
        if (r.frameHeight) out.rtc_send_height = r.frameHeight;
        if (r.qualityLimitationReason && r.qualityLimitationReason !== lastReason) {
          lastReason = r.qualityLimitationReason;
          rec.event('rtc_quality_limit', { reason: lastReason });
        }
        out.rtc_limit_cpu = r.qualityLimitationReason === 'cpu' ? 1 : 0;
      }
    });
    (await pc2.getStats()).forEach((r) => {
      if (r.type === 'inbound-rtp' && r.kind === 'video') {
        bytesRecv += r.bytesReceived || 0;
        framesDecoded += r.framesDecoded || 0;
        decodeTime += r.totalDecodeTime || 0;
        if (r.framesPerSecond != null) out.rtc_recv_fps = r.framesPerSecond;
      }
    });
    if (last) {
      // Loopback: bytes gửi đi = bytes 1 đầu cuộc gọi sẽ upload; nhận = download.
      rec.bytes('rtc', bytesSent - last.bytesSent, bytesRecv - last.bytesRecv);
      const dEnc = framesEncoded - last.framesEncoded;
      const dDec = framesDecoded - last.framesDecoded;
      if (dEnc > 0) out.rtc_encode_ms = ((encodeTime - last.encodeTime) / dEnc) * 1000;
      if (dDec > 0) out.rtc_decode_ms = ((decodeTime - last.decodeTime) / dDec) * 1000;
    }
    last = { bytesSent, bytesRecv, framesEncoded, encodeTime, framesDecoded, decodeTime };
    return out;
  };
  const unprobe = rec.addProbe(probe);

  return {
    stop() {
      unprobe();
      pc1.close(); pc2.close();
      remote.srcObject = null;
      remote.remove();
    },
  };
}
