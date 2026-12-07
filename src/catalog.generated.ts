import type { WallpaperPack } from './types.ts';

export const generatedCatalog: WallpaperPack[] = [
  {
    "id": "fluid",
    "title": "Fluid",
    "badge": "web",
    "entryUrl": "/wallpapers/fluid/index.html",
    "thumbnailUrl": "/wallpapers/fluid/thumbnail.svg",
    "properties": {
      "speed": {
        "type": "slider",
        "text": "Speed",
        "value": 1,
        "min": 0.2,
        "max": 2,
        "step": 0.1
      },
      "colorIntensity": {
        "type": "slider",
        "text": "Colour intensity",
        "value": 0.8,
        "min": 0,
        "max": 1,
        "step": 0.05
      },
      "bloom": {
        "type": "checkbox",
        "text": "Bloom",
        "value": true
      }
    },
    "audioEnabled": false
  },
  {
    "id": "shader-demo",
    "title": "Nebula",
    "badge": "shader",
    "entryUrl": "/wallpapers/shader-demo/index.html",
    "thumbnailUrl": "/wallpapers/shader-demo/thumbnail.svg",
    "properties": {
      "speed": {
        "type": "slider",
        "text": "Speed",
        "value": 1,
        "min": 0.2,
        "max": 2,
        "step": 0.1
      },
      "palette": {
        "type": "dropdown",
        "text": "Palette",
        "value": 0,
        "items": [
          "Midnight",
          "Ember",
          "Ice",
          "Magenta"
        ]
      }
    },
    "audioEnabled": false
  },
  {
    "id": "video-demo",
    "title": "Video Demo",
    "badge": "video",
    "entryUrl": "/wallpapers/video-demo/index.html",
    "thumbnailUrl": "/wallpapers/video-demo/thumbnail.svg",
    "properties": {},
    "audioEnabled": false
  },
  {
    "id": "visualizer",
    "title": "Spectrum",
    "badge": "web",
    "entryUrl": "/wallpapers/visualizer/index.html",
    "thumbnailUrl": "/wallpapers/visualizer/thumbnail.svg",
    "properties": {
      "sensitivity": {
        "text": "Sensitivity",
        "type": "slider",
        "value": 1,
        "min": 0.2,
        "max": 3,
        "step": 0.1
      },
      "colour": {
        "text": "Colour",
        "type": "color",
        "value": "#4ea1ff"
      }
    },
    "audioEnabled": true
  },
  {
    "id": "web-demo",
    "title": "Web Demo",
    "badge": "web",
    "entryUrl": "/wallpapers/web-demo/index.html",
    "thumbnailUrl": "/wallpapers/web-demo/thumbnail.svg",
    "properties": {
      "speed": {
        "type": "slider",
        "text": "Speed",
        "value": 1,
        "min": 0.2,
        "max": 2,
        "step": 0.1
      },
      "accent": {
        "type": "color",
        "text": "Accent",
        "value": "#4ea1ff"
      }
    },
    "audioEnabled": false
  }
];
