const Stage = (() => {
  // Analytic wavefronts share the same radii with the sound engine.
  function waterSurface(off) {
    let gl,
      draw = null;
    try {
      gl = off.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
      });
      if (!gl) throw Error('No WebGL');
      function shader(type, code) {
        let s = gl.createShader(type);
        gl.shaderSource(s, code);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
        return s;
      }
      let program = gl.createProgram();
      gl.attachShader(
        program,
        shader(gl.VERTEX_SHADER, 'attribute vec2 v;void main(){gl_Position=vec4(v,0.,1.);}'),
      );
      gl.attachShader(
        program,
        shader(
          gl.FRAGMENT_SHADER,
          `
 precision highp float;
 uniform vec4 waves[14];
 uniform float anim;
 uniform int number;
 uniform vec2 size;
 uniform vec2 metric;
 float sq(float k){return k*k;}
 float curve(vec2 q){
    return sin(q.x*1.36+q.y*.7+.62*sin(q.y*1.4))*.42+
      sin(q.y*1.67+q.x*.74+sin(q.x*2.))*.41+cos(q.x*1.83-q.y*1.9)*.19;
 }
 void main(){
   vec2 pt=vec2(gl_FragCoord.x,size.y-gl_FragCoord.y),p=pt/size;
   pt=p*metric;
   float time=anim*.17;
   float shimmer=0.;vec2 slope=vec2(0.);float elevation=0.;
   for(int i=0;i<14;i++){
     if(i>=number) break;
     vec4 w=waves[i];vec2 q=pt-w.xy;
     float d=length(q),front=w.z-d;
     if(front< -10.||front>157.)continue;
     float amp=w.w*smoothstep(-10.,4.,front)*exp(-.022*max(front,0.));
     float phase=.178*front+.00083*sq(max(front,0.));
     float strength=amp*(cos(phase)+.28*cos(phase*1.95));
     slope+=strength*q/max(d,1.);
     shimmer+=amp*(.48+.52*sin(phase));
     elevation+=amp*sin(phase);
   }
   vec2 uv=p+vec2(.023,.015)*slope;
   float light=clamp(.98-uv.y*.98+uv.x*.18,0.,1.);
   vec3 ink=mix(vec3(.008,.062,.099),vec3(.012,.328,.366),light);
   float pocket=length((uv-vec2(.74,.24))*vec2(.92,1.27));
   ink+=vec3(.045,.33,.254)*exp(-pocket*3.);
   vec2 q=uv*vec2(10.1,7.6);float aa=curve(q*.75+vec2(time,-time*.4));
   float bb=curve(q*1.45+1.58*aa+vec2(-time*.4,time));
   float cc=curve(q*2.25+bb+vec2(time,0.));
   float caustics=pow(max(0.,1.-abs(aa+.33*bb+.11*cc)),5.);
   ink+=vec3(.09,.26,.216)*(.41*aa+.27*bb+.27*caustics+.099*cc)*(.65+.5*light);
   ink+=vec3(.65,.79,.65)*pow(max(0.,1.-pocket),7.)*.33;
   vec2 n=slope*1.47+vec2(.12*aa,.14*bb);
   vec3 N=normalize(vec3(n,1.0));vec3 L=normalize(vec3(.5,-.65,1.));float shine=max(0.,dot(N,L));
   float glint=pow(shine,21.)+pow(shine,70.);
   ink*=clamp(1.+elevation*.3+.29*dot(n,vec2(-.2,-.77)),.49,1.51);
   ink+=glint*vec3(.94,.97,.79)*.88+vec3(.22,.65,.61)*shimmer*.42;
   ink+=vec3(.24,.52,.44)*pow(clamp(length(slope)*.86,0.,1.),4.);
   float edge=smoothstep(.33,.77,length((p-.5)*vec2(.9,1.1)));
   ink=mix(ink,vec3(.003,.052,.08),edge*.73);
   gl_FragColor=vec4(ink,1.);
 }`,
        ),
      );
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      let pos = gl.getAttribLocation(program, 'v');
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
      const slots = gl.getUniformLocation(program, 'waves[0]'),
        count = gl.getUniformLocation(program, 'number'),
        phase = gl.getUniformLocation(program, 'anim'),
        data = new Float32Array(56);
      const size = gl.getUniformLocation(program, 'size'),
        metric = gl.getUniformLocation(program, 'metric');
      draw = (waves, t, w, h) => {
        gl.viewport(0, 0, off.width, off.height);
        gl.uniform2f(size, off.width, off.height);
        gl.uniform2f(metric, w, h);
        if (gl.isContextLost()) return false;
        let j = 0;
        for (let [x, y, r, a] of waves) {
          data[j++] = x;
          data[j++] = y;
          data[j++] = r;
          data[j++] = a;
        }
        gl.uniform1f(phase, t);
        gl.uniform1i(count, waves.length);
        gl.uniform4fv(slots, data);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return true;
      };
    } catch (err) {
      draw = null;
    }
    return draw;
  }

  const bg = document.getElementById('water'),
    screen = document.getElementById('surface');
  const water = waterSurface(bg);
  const c = screen.getContext('2d'),
    tau = Math.PI * 2;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const dust = Array.from({ length: 540 }, (_, i) => [
    (i * 1.61803) % 1,
    Math.abs(Math.sin(i * 47.741) * 11) % 1,
    0.32 + (i % 9) * 0.097,
  ]);
  let W, H, scale;
  function resize() {
    W = screen.clientWidth;
    H = screen.clientHeight;
    scale = Math.min(devicePixelRatio || 1, 2, 2100 / Math.max(W, H));
    screen.width = Math.round(W * scale);
    screen.height = Math.round(H * scale);
    bg.width = Math.round(W * Math.min(scale, 1.5, 1400 / W));
    bg.height = Math.round(H * Math.min(scale, 1.5, 1400 / W));
    c.setTransform(scale, 0, 0, scale, 0, 0);
  }
  new ResizeObserver(resize).observe(screen);
  resize();
  function disc(x, y, r, fill, stroke = null, width = 1) {
    c.beginPath();
    c.arc(x, y, r, 0, tau);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.lineWidth = width;
      c.strokeStyle = stroke;
      c.stroke();
    }
  }
  function glow(x, y, r, colour, alpha = 1) {
    if (r <= 0) return;
    const fill = c.createRadialGradient(x, y, 0, x, y, r);
    fill.addColorStop(0, '#ffffee');
    fill.addColorStop(0.13, colour + 'ce');
    fill.addColorStop(1, colour + '00');
    c.save();
    c.globalAlpha = Lab.clamp(alpha);
    disc(x, y, r, fill);
    c.restore();
  }
  function marker(x, y, gold = false) {
    glow(x, y, 36, gold ? '#ffb555' : '#97fff3', 0.68);
    disc(x, y, 4, '#ffffe8');
    disc(x, y, 9, null, '#ffffecbf', 1);
  }
  function ocean(t, hits, ratio, s, idle) {
    const w = 950 * Math.sqrt(ratio),
      h = 950 / Math.sqrt(ratio);
    const loop = reduce.matches ? 0 : Math.sin(t * 0.86);
    const span = Lab.clamp(
      Math.hypot(0.281 * Math.sqrt(ratio), 0.145 / Math.sqrt(ratio)) / 0.375,
      0.89,
      1.24,
    );
    const samples = idle
      ? [
          [0.36, 0.455, (0.232 + loop * 0.009) * span, 0.96],
          [0.641, 0.6, (0.192 - loop * 0.007) * span, 0.93],
          [0.775, 0.283, 0.055 + loop * 0.005, 0.78],
          [0.194, 0.758, 0.038, 0.46],
        ]
      : hits
          .filter((n) => n.kind !== 'bell')
          .slice(-14)
          .map((n) => {
            const dt = Math.max(0, t - n.t);
            return [n.x, n.y, dt * Lab.speed(s), Lab.clamp(1 - dt / 2.55) ** 1.55 * n.gain * 1.2];
          })
          .filter((wave) => wave[3] > 0.02);
    const ws = samples.map(([x, y, r, a]) => [w * x, h * y, 950 * r, a]);
    const drawn = water && water(ws, reduce.matches ? 1 : performance.now() * 0.001, w, h);
    bg.hidden = !drawn;
    if (!drawn) {
      const sea = c.createRadialGradient(
        W * 0.65,
        H * 0.24,
        0,
        W * 0.65,
        H * 0.24,
        Math.max(W, H) * 0.85,
      );
      sea.addColorStop(0, '#36bea8');
      sea.addColorStop(0.48, '#085969');
      sea.addColorStop(1, '#021622');
      c.fillStyle = sea;
      c.fillRect(0, 0, W, H);
    }
    c.save();
    c.scale(W / w, H / h);
    for (const [x, y, r, a] of ws) {
      c.save();
      c.globalAlpha = Lab.clamp(a);
      if (!drawn) {
        glow(x, y, 80, '#78ddca', 0.5);
        for (let i = 0; i < 8; i++) {
          const k = r - 22 * i;
          if (k < 1) break;
          c.globalAlpha = a * (1 - i * 0.122);
          disc(x, y + 6, k, null, '#00182a70', 10);
          disc(x, y, k, null, '#82ffea92', 4);
          c.beginPath();
          c.arc(x, y, k, -1.64, -0.36);
          c.strokeStyle = '#f6fff6';
          c.lineWidth = 3.5;
          c.stroke();
        }
      }
      c.globalAlpha = Lab.clamp(a * 0.82);
      disc(x, y, r, null, '#cafff6ac', 1.2);
      for (let i = 0; i < Math.min(r * 0.7, 134); i++) {
        const theta = i * 2.4 + x,
          dist = r + Math.sin(i * 45.14) * 9;
        disc(
          x + dist * Math.cos(theta),
          y + dist * Math.sin(theta),
          0.48 + Math.cos(i * 56) ** 8 * 1.7,
          '#fffde1b0',
        );
      }
      c.restore();
    }
    c.restore();
    if (idle) {
      marker(0.36 * W, 0.455 * H);
      marker(0.641 * W, 0.6 * H);
      const cross = Lab.meet(
        { x: 0.36, y: 0.455, hz: 1, t: 0 },
        { x: 0.641, y: 0.6, hz: 1, t: 0 },
        1,
        ratio,
      );
      if (cross && s.harmony) glow(W * cross.x, H * cross.y, 40 + loop * 4, '#ffba63', 0.88);
    }
    for (const n of hits) {
      const dt = t - n.t;
      if (dt < 0) continue;
      if (n.kind !== 'bell') {
        if (dt < 0.38) glow(n.x * W, n.y * H, 56, '#adffec', 1 - dt / 0.38);
        continue;
      }
      if (dt > 0.95) continue;
      const x = n.x * W,
        y = n.y * H;
      glow(x, y, 62 + dt * 60, '#ff9a42', (1 - dt) ** 2);
      c.save();
      c.globalAlpha = (1 - dt) ** 2;
      disc(x, y, 6 + dt * 80, null, '#ffe396', 1.5);
      for (let i = 0; i < 32; i++) {
        let r = (0.24 + Math.sin(i * 513) ** 2) * (6 + 76 * Math.sqrt(dt));
        disc(
          x + Math.cos(i * 2.4) * r,
          y + Math.sin(i * 2.4) * r,
          0.88 + 1.35 * (1 - dt),
          '#ffefbd',
        );
      }
      c.restore();
    }
  }
  function backdrop(a, b, d) {
    bg.hidden = true;
    const l = c.createLinearGradient(0, 0, W * 0.35, H);
    l.addColorStop(0, a);
    l.addColorStop(0.54, b);
    l.addColorStop(1, d);
    c.fillStyle = l;
    c.fillRect(0, 0, W, H);
  }
  function silk(t, hits, s, idle) {
    backdrop('#111b34', '#292958', '#090e29');
    const still = reduce.matches ? 0 : t;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < s.count; i++) {
      const u = (i + 0.5) / s.count,
        x = W * u;
      const n = hits.findLast((n) => Math.abs(n.x - u) < 0.001),
        dt = n ? t - n.t : 10;
      const strength = n ? Math.exp(-dt * 2.5) * n.gain : 0;
      const y0 = H * (0.54 + 0.19 * Math.cos(i * 0.72 + still * 0.51));
      const col = i % 3 === 1 ? '#ffd6ad' : '#9bdbff';
      for (let j = -8; j <= 8; j++) {
        c.beginPath();
        const v = j / 8;
        for (let y = 0; y <= H + 4; y += 4) {
          let b = Math.sin((Math.PI * y) / H),
            wave = Math.sin((y / H) * 5 + u * 4 + still * 0.6);
          let bend = ((v * (0.18 + Math.abs(wave) * 0.82) * W) / s.count) * 0.46;
          const wobble = strength * Math.sin(dt * 53 + v) * Math.min(47, (W / s.count) * 0.7);
          c.lineTo(x + b * (bend + wobble + wave * W * 0.006), y);
        }
        c.strokeStyle = col;
        c.globalAlpha = (j === 0 ? 0.64 : 0.082) + 0.19 * strength;
        c.lineWidth = j === 0 ? 1.25 : 0.76;
        c.stroke();
      }
      c.globalAlpha = 1;
      if (idle) glow(x, y0, 14 + 12 * Math.sin(i) ** 2, col, 0.8);
      if (strength > 0.01) glow(x, n.y * H, 82, col, strength);
    }
    c.restore();
  }
  function orbit(t, hits, contacts, s, idle) {
    backdrop('#301934', '#542733', '#1c1124');
    let centers = idle
      ? [
          [0.245, 0.59],
          [0.482, 0.41],
          [0.735, 0.62],
        ]
      : contacts.map((p) => [p.x, p.y]);
    const size = Math.min(W, H);
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const [u, v] of centers) {
      const x = u * W,
        y = v * H,
        rad = size * (0.11 + v * 0.17);
      const beat = Lab.period(s, u);
      const last = hits.findLast((n) => Math.hypot(n.x - u, n.y - v) < 0.045);
      const phase = (reduce.matches && idle ? 0 : (t - (last?.t || 0)) / beat) * tau;
      for (let j = 0; j < 27; j++) {
        const m = j / 27;
        c.save();
        c.translate(x, y);
        c.rotate(m * 1.1 + 0.56);
        c.beginPath();
        c.ellipse(0, 0, rad * (0.91 + 0.4 * m), rad * (0.5 + m * 0.5), 0, 0, tau);
        c.strokeStyle = 'rgba(255,156,104,' + (0.08 + 0.09 * m) + ')';
        c.lineWidth = 0.75;
        c.stroke();
        c.restore();
      }
      disc(x, y, rad, null, '#ffd696bb');
      glow(x + Math.cos(phase) * rad, y + Math.sin(phase) * rad, 22, '#ffad65');
      disc(x + Math.cos(phase) * rad, y + Math.sin(phase) * rad, 4, '#fff8d7');
      glow(x, y, rad * 0.67, '#fe764b', 0.85);
    }
    for (const n of hits) {
      const a = Lab.clamp(1 - (t - n.t) / 0.8);
      if (!a) continue;
      c.globalAlpha = a;
      disc(n.x * W, n.y * H, 6 + size * 0.39 * (1 - a), null, '#ffda95', 1.5);
    }
    c.restore();
  }
  function draw(t, hits, contacts, settings, idle, ratio = W / H) {
    c.clearRect(0, 0, W, H);
    if (settings.mode === 'ripple') ocean(t, hits, ratio, settings, idle);
    if (settings.mode === 'strings') silk(t, hits, settings, idle);
    if (settings.mode === 'orbit') orbit(t, hits, contacts, settings, idle);
    c.save();
    for (const [x, y, r] of dust) {
      c.globalAlpha = 0.24 + 0.18 * Math.sin((reduce.matches ? 0 : t) + y * 513);
      disc(x * W, y * H, r, '#fffde2');
    }
    c.restore();
    for (const p of contacts) marker(p.x * W, p.y * H);
  }
  return { draw };
})();
