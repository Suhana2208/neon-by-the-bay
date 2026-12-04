"""
city_shader.py - how every surface in the city gets lit (a "shader" is a tiny
program that runs on the graphics card, once for every pixel).

For each pixel it adds up:
    sun light     - bright and warm, only where the sun can reach (shadows!)
    sky light     - blue-ish light from above, darker from below (the ground)
then makes far-away things hazy, and squeezes the bright colours like a film
camera does (tone mapping), so nothing looks flat or burnt out.

The numbers it uses (sky colours, haze, exposure) are in SETTINGS below.
Extras you can switch on per object with entity.set_shader_input(...):
    gloss     0..1  - shiny paint and glass reflect the sky (cars, windows)
    alpha_cut 0..1  - see-through gaps in leaves: pixels less solid than this vanish
    glow      0..1  - lights up by itself (signs, lamps)

Ursina's own `unlit=True` still works: those things ignore the light.
"""
from ursina import Vec2, Vec3
from ursina.shader import Shader

city_shader = Shader(name='city_shader', language=Shader.GLSL, vertex='''#version 150
uniform struct {
    vec4 position; vec3 color; vec3 attenuation; vec3 spotDirection;
    float spotCosCutoff; float spotExponent;
    sampler2DShadow shadowMap; mat4 shadowViewMatrix;
} p3d_LightSource[1];
uniform mat4 p3d_ModelViewProjectionMatrix;
uniform mat4 p3d_ModelViewMatrix;
uniform mat4 p3d_ModelMatrix;
uniform mat3 p3d_NormalMatrix;
uniform vec2 texture_scale;
uniform vec2 texture_offset;
in vec4 vertex;
in vec3 normal;
in vec4 p3d_Color;
in vec2 p3d_MultiTexCoord0;
out vec2 uv;
out vec4 vcolor;
out vec3 view_normal;
out vec3 world_normal;
out vec3 world_pos;
out vec4 shadow_coord;
out float has_normal;

void main() {
    gl_Position = p3d_ModelViewProjectionMatrix * vertex;
    vec3 view_pos = vec3(p3d_ModelViewMatrix * vertex);
    world_pos = (p3d_ModelMatrix * vertex).xyz;
    has_normal = dot(normal, normal) > 0.01 ? 1.0 : 0.0;
    view_normal = p3d_NormalMatrix * normal;
    world_normal = mat3(p3d_ModelMatrix) * normal;
    shadow_coord = p3d_LightSource[0].shadowViewMatrix * vec4(view_pos, 1.0);
    uv = p3d_MultiTexCoord0 * texture_scale + texture_offset;
    vcolor = p3d_Color;
}
''', fragment='''#version 150
uniform struct {
    vec4 position; vec3 color; vec3 attenuation; vec3 spotDirection;
    float spotCosCutoff; float spotExponent;
    sampler2DShadow shadowMap; mat4 shadowViewMatrix;
} p3d_LightSource[1];
uniform sampler2D p3d_Texture0;
uniform vec4 p3d_ColorScale;
uniform vec3 camera_world_position;
uniform vec3 sky_light;
uniform vec3 ground_light;
uniform vec3 sky_top;
uniform vec3 sky_horizon;
uniform vec3 haze_color;
uniform float haze_start;
uniform float haze_end;
uniform float exposure;
uniform float shadow_size;
uniform float gloss;
uniform float alpha_cut;
uniform float glow;
in vec2 uv;
in vec4 vcolor;
in vec3 view_normal;
in vec3 world_normal;
in vec3 world_pos;
in vec4 shadow_coord;
in float has_normal;
out vec4 fragment_color;

vec3 to_linear(vec3 c) { return pow(c, vec3(2.2)); }
vec3 to_screen(vec3 c) { return pow(c, vec3(1.0 / 2.2)); }
vec3 film(vec3 x) {                         // ACES filmic curve
    x *= exposure;
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

float sun_shadow() {
    vec3 p = shadow_coord.xyz / shadow_coord.w;
    if (p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0) return 1.0;    // outside the shadow map: in the sun
    float s = 0.0;
    float d = 1.0 / shadow_size;
    for (int x = -1; x <= 1; x++)
        for (int y = -1; y <= 1; y++)
            s += texture(p3d_LightSource[0].shadowMap, vec3(p.xy + vec2(x, y) * d * 1.2, p.z - 0.0006));
    return s / 9.0;
}

void main() {
    vec4 base = texture(p3d_Texture0, uv) * p3d_ColorScale * vcolor;
    if (base.a < alpha_cut) discard;
    vec3 albedo = to_linear(base.rgb);
    vec3 to_cam = camera_world_position - world_pos;
    float dist = length(to_cam);
    vec3 V = to_cam / max(dist, 0.0001);
    vec3 sun = p3d_LightSource[0].color;
    vec3 lit;

    if (dot(sun, vec3(1.0)) < 0.001) {
        lit = albedo * 1.15;                          // unlit=True: shows its own colour
    } else {
        vec3 N = has_normal > 0.5 ? normalize(world_normal) : vec3(0.0, 1.0, 0.0);
        vec3 Nv = has_normal > 0.5 ? normalize(view_normal) : vec3(0.0, 1.0, 0.0);
        if (!gl_FrontFacing) { N = -N; Nv = -Nv; }    // leaves are seen from both sides
        vec3 L = normalize(p3d_LightSource[0].position.xyz);
        float ndl = has_normal > 0.5 ? max(dot(Nv, L), 0.0) : 0.6;
        if (alpha_cut > 0.0) ndl = ndl * 0.75 + 0.25;  // light shines through leaves a little
        float shade = ndl > 0.0 ? sun_shadow() : 0.0;
        vec3 ambient = mix(ground_light, sky_light, N.y * 0.5 + 0.5);
        lit = albedo * (sun * ndl * shade + ambient);
        // a soft glint of the sun, and on shiny things the sky reflected
        float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
        if (gloss > 0.0) {
            vec3 R = reflect(-V, N);
            vec3 env = R.y > 0.0 ? mix(sky_horizon, sky_top, pow(R.y, 0.6)) : ground_light * 1.4;
            float k = gloss * (0.06 + 0.94 * fres);
            lit = mix(lit, env * mix(0.35, 1.0, shade), k);
            vec3 Hv = normalize(L + vec3(0.0, 0.0, 1.0));
            lit += sun * pow(max(dot(Nv, Hv), 0.0), 90.0) * shade * gloss * 3.0;
        }
    }
    lit += albedo * glow * 2.5;
    // haze: far away things fade into the colour of the sky near the horizon
    float h = clamp((dist - haze_start) / (haze_end - haze_start), 0.0, 1.0);
    lit = mix(lit, to_linear(haze_color), h * h * (3.0 - 2.0 * h) * 0.85);
    fragment_color = vec4(to_screen(film(lit)), base.a);
}
''', default_input={
    # only these are copied onto every object; everything else is set ONCE for the whole scene (see SETTINGS)
    'texture_scale': Vec2(1, 1),
    'texture_offset': Vec2(0, 0),
})

# Settings shared by the whole city. They are given to the scene (the root of everything),
# and every object inherits them - unless it sets its own, e.g. car.set_shader_input('gloss', 0.5)
SETTINGS = {
    'sky_light': Vec3(0.30, 0.38, 0.52),       # light from the blue sky above
    'ground_light': Vec3(0.20, 0.18, 0.15),    # light bounced up from the ground
    'sky_top': Vec3(0.18, 0.36, 0.75),         # what shiny things reflect when they face up
    'sky_horizon': Vec3(0.62, 0.74, 0.86),     # ... and sideways
    'haze_color': Vec3(201, 220, 234) / 255,       # the pale blue at the bottom of the sky
    'haze_start': 60.0,
    'haze_end': 420.0,
    'exposure': 1.0,
    'shadow_size': 4096.0,
    'gloss': 0.0,
    'alpha_cut': 0.0,
    'glow': 0.0,
    'camera_world_position': Vec3(0, 0, 0),
}


def follow_camera():
    """Tell the shader where the camera is, once per frame, for the whole scene at once.
    (Setting it on every single object every frame would be thousands of calls - slow!)"""
    from ursina import Entity, camera, scene

    for key, value in SETTINGS.items():
        scene.set_shader_input(key, value)

    def update():
        scene.set_shader_input('camera_world_position', camera.world_position)
    Entity(name='camera_follower', update=update, eternal=True)
