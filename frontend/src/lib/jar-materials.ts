/** Camera looks down slightly from +Z. One set of Euler angles per coin instance. */
export const vertex = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec3 center;
layout(location = 3) in vec3 angles;
uniform vec2 pose;
uniform bool shadowPass;
out vec3 local, world, eye, N, lightSpace;
out mat3 basis;
const vec3 light = normalize(vec3(-.5, 1., .42));

mat3 turn(vec3 a) {
  vec3 c = cos(a), s = sin(a);
  return mat3(c.z,s.z,0, -s.z,c.z,0, 0,0,1)
       * mat3(c.y,0,-s.y, 0,1,0, s.y,0,c.y)
       * mat3(1,0,0, 0,c.x,s.x, 0,-s.x,c.x);
}
void main() {
  local = position;
  mat3 model = turn(angles);
  vec3 p = model * local + center - vec3(0,1.135,0);
  world = p;
  vec3 right = normalize(cross(vec3(0,0,1), light));
  lightSpace = vec3(dot(p, right), dot(p, cross(light, right)), -dot(p,light)) / 1.55;
  mat3 view = turn(vec3(.185 + pose.y * .75, -pose.y * 1.8, pose.y));
  basis = view * model;
  N = basis * normal;
  eye = view * p + vec3(0,pose.x,0);
  gl_Position = shadowPass ? vec4(lightSpace,1.)
      : vec4(eye.xy / vec2(1.575,1.4), -eye.z / 4., 1. - eye.z * .065);
}`;

// A small studio environment made from soft boxes, sky and a dark horizon.
// Glass samples the already rendered contents with a displaced screen coordinate.
export const fragment = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 local, world, eye, N, lightSpace;
in mat3 basis;
uniform int part;
uniform float radius, renderScale;
uniform sampler2D decal, scene;
uniform sampler2DShadow shadows;
out vec4 color;

float band(float x, float center, float width, float feather) {
  return 1. - smoothstep(width,width+feather,abs(x-center));
}

vec3 studio(vec3 r) {
  float brightness = .1 + .68 * smoothstep(.05,.52,r.y) + .4*smoothstep(.28,.85,-r.y);
  brightness += .38 * band(r.y,-.35,.04,.32);
  brightness += 1.55 * band(r.x,-.77,.075,.09) * smoothstep(-.45,.2,r.z);
  brightness += .72 * band(r.x,.86,.05,.14) * smoothstep(-.4,.15,r.z);
  brightness += 1.35 * band(r.y,.64,.04,.15);
  return vec3(brightness);
}

float visibility() {
  return texture(shadows, lightSpace * .5 + vec3(.5,.5,.497));
}

vec3 metal(vec3 n, vec3 v, float grain) {
  vec3 r = reflect(-v,n);
  float glare = pow(max(0.,dot(r,normalize(vec3(-.4,.6,.7)))),28.);
  return vec3(.1,.135,.18) + vec3(.44,.49,.53)*studio(r) + glare + grain;
}

vec3 gold(vec3 n, vec3 v) {
  vec2 xy = local.xz / radius;
  float dist = length(xy);
  float az = atan(local.x,local.z);
  // Reeded edges catch alternate bright and dark strips of light.
  if (dist > .991) {
    n = normalize(n + basis * vec3(cos(az),0,-sin(az)) * sin(az*76.)*.32);
  } else if (dist < .815) {
    vec2 uv = xy * .22 + vec2(.25,.25);
    uv.y = .5 - uv.y;
    float dx = texture(decal,uv+vec2(.003,0)).a - texture(decal,uv-vec2(.003,0)).a;
    float dz = texture(decal,uv+vec2(0,.003)).a - texture(decal,uv-vec2(0,.003)).a;
    n = normalize(n + basis * vec3(-dx,0,dz)*.95);
  }
  vec3 r = reflect(-v,n);
  float key = max(0.,dot(n,normalize(vec3(-.45,.75,.6))));
  float shine = pow(max(0.,dot(r,normalize(vec3(-.4,.65,.7)))),14.);
  float light = visibility();
  float edge = smoothstep(.45, .94, length(world.xz));
  float ambient = mix(.84, 1., edge);
  vec3 base = vec3(.88,.405,.022) * (.67+.23*key+.17*light);
  vec3 reflection = vec3(1.,.73,.135)*studio(r) * (.39 + .27*light);
  vec3 tint = base + reflection + vec3(1.,.92,.56)*shine;
  tint += vec3(.23,.18,.13)*smoothstep(1.25,2.,tint.r);
  return tint * ambient * mix(.79,1.,light);
}

vec4 glass(vec3 n, vec3 v) {
  float facing = abs(dot(n, v));
  float edge = pow(1.-facing,2.);
  vec3 r = reflect(-v,n);
  float a = atan(local.x,local.z);
  float y = local.y;
  // A pair of wide vertical windows reflected around the cylinder.
  float streak = band(a, -.91 + y*.045, .046,.045) * band(y,1.25,.25,.38);
  streak += band(a,-.68,.012,.02) * band(y,1.37,.15,.13) * .92;
  streak += band(a,1.12,.032,.06)*band(y,1.12,.4,.32);
  streak += band(a,.83,.008,.02)*band(y,1.37,.16,.13)*.75;
  float bevel = smoothstep(.018,.28,abs(dot(n,basis[1])));
  vec3 reflection = mix(vec3(.22,.39,.45),vec3(.69,.85,.9),facing) * (.27+.74*studio(r));
  float alpha = min(.94,.049 + edge*1.12 + bevel*.42);
  if(part == 3) {
    if(y < .14) {
      float shadow = 1. - visibility();
      return vec4(mix(reflection,vec3(.29,.2,.08),shadow*.64),.33 + .23*shadow);
    }
    return vec4(reflection,alpha*.58);
  }
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(scene,0));
  vec2 offset = n.xy * (.004 + edge*.048 + bevel*.023);
  vec4 behind = texture(scene, uv-offset*renderScale);
  float gleam = min(.93, streak*.89 + .68*band(facing,.225,.02,.045));
  vec4 result = mix(behind, vec4(reflection,1.),alpha);
  result = mix(result,vec4(.97,1.,1.,1.),gleam);
  // The label is attached to the front of the cylinder, including during the hop.
  if(local.z > .30) {
    vec2 p = vec2(a/1.125,(y-.697)/.287);
    vec2 bevelDist = max(abs(p) - vec2(.932,.82),0.);
    float d = length(bevelDist*vec2(1.,.38));
    float paper = 1. - smoothstep(.064,.071,d);
    if(paper > 0.) {
      vec2 uvPaper = vec2(local.x/.904, -p.y)*.5+.5;
      vec3 ink = texture(decal,vec2(uvPaper.x, .5+uvPaper.y*.5)).rgb;
      float shade = 1.04 - .25 * pow(abs(p.x),3.) - .055*p.x;
      float noise = fract(sin(dot(local.xy,vec2(82.31,46.24)))*12984.);
      result = mix(result,vec4(ink*shade + (noise-.5)*.021,1.),paper);
    }
  }
  return result;
}

void main() {
  vec3 n = normalize(N), v = normalize(vec3(0.,0.,15.38)-eye);
  if(part == 1) {
    color = vec4(gold(n,v),1.);
  } else if(part == 5) {
    // Flat crown and pavilion facets. Alternate bright and dark reflections.
    vec3 facet = normalize(cross(dFdx(eye), dFdy(eye)));
    vec3 ray = reflect(-v,facet);
    float fire = .5 + .5 * sin(ray.x * 17. + ray.y * 11.);
    vec3 crystal = mix(vec3(.05,.38,.9),vec3(.29,1.,1.),fire);
    color = vec4(crystal + .38 * studio(ray),1.);
  } else if(part == 2) {
    float a = atan(local.x,local.z);
    float ribs = band(local.y,2.018,.046,.017);
    float groove = sin(a*124.);
    n = normalize(n + basis * vec3(cos(a),0,-sin(a)) * groove * .33 * ribs);
    vec3 surface = metal(n,v,.028*sin(local.y*830.)) * (1.-.19*ribs*groove);
    if(local.y > 2.115) {
      // Slot cut into the top, with a polished edge.
      float slot = length(vec2(max(0.,abs(local.x)-.36), local.z));
      surface = mix(vec3(.048,.06,.085),surface,smoothstep(.04,.053,slot));
      surface += .32*band(slot,.061,.003,.008);
    }
    color = vec4(surface,1.);
  } else {
    color = glass(n,v);
  }
}`;
