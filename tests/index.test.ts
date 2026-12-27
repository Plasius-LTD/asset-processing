import { describe, expect, it } from "vitest";
import {
  ASSET_PROCESSING_OPERATIONS,
  MODEL_CONVERSION_OPERATIONS,
  MIXAMO_FARM_ADVENTURE_CLIP_IDS,
  createModelConversionProcessingPlan,
  createDefaultProcessingPlan,
  extractGltfMaterialTextureMetadata,
  extractMixamoAnimationMetadata,
  isMixamoFarmAdventureClipId,
  resolveModelContentType,
  resolveAssetProcessingContentType,
  resolveModelSourceFormat,
  type ModelFileReferenceKind,
  type CreateModelConversionProcessingPlanInput,
  validateEnvironmentPropAsset,
  validateProfessionalCharacterAsset,
  validateProfessionalRootMotionProfile,
} from "../src/index.js";

const texturedSkinnedDocument = {
  bufferViews: [{ byteLength: 128 }, { byteLength: 256 }],
  images: [
    { name: "Peasant_Girl_diffuse.png", mimeType: "image/png", bufferView: 0 },
    { name: "Peasant_Girl_normal.png", mimeType: "image/png", bufferView: 1 },
  ],
  textures: [{ source: 0 }, { source: 1 }],
  materials: [
    {
      name: "Peasant_Girl",
      pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
      normalTexture: { index: 1 },
    },
  ],
  meshes: [
    {
      primitives: [
        {
          material: 0,
          attributes: {
            POSITION: 0,
            NORMAL: 1,
            TEXCOORD_0: 2,
            JOINTS_0: 3,
            WEIGHTS_0: 4,
          },
        },
      ],
    },
  ],
  skins: [{ joints: Array.from({ length: 69 }, (_, index) => index) }],
};

describe("asset processing", () => {
  it("resolves runtime content types", () => {
    expect(resolveModelContentType("chair.gltf")).toBe("model/gltf+json");
    expect(resolveModelContentType("chair.glb")).toBe("model/gltf-binary");
    expect(resolveModelContentType("texture.jpeg")).toBe("image/jpeg");
    expect(resolveModelContentType("texture.webp")).toBe("image/webp");
    expect(resolveModelContentType("chair.OBJ")).toBe("model/obj");
    expect(resolveModelContentType("chair.mtl")).toBe("model/mtl");
    expect(resolveModelContentType("chair.fbx")).toBe("application/octet-stream");
    expect(resolveModelContentType("part.step")).toBe("model/step");
    expect(resolveModelContentType("part.stp")).toBe("model/step");
    expect(resolveModelContentType("part.iges")).toBe("model/iges");
    expect(resolveModelContentType("part.igs")).toBe("model/iges");
    expect(resolveModelContentType("building.ifc")).toBe("application/x-step");
    expect(resolveModelContentType("scene.usd")).toBe("application/octet-stream");
    expect(resolveModelContentType("scene.usda")).toBe("model/vnd.usda");
    expect(resolveModelContentType("scene.usdc")).toBe("application/octet-stream");
    expect(resolveModelContentType("scene.usdz")).toBe("model/vnd.usdz+zip");
    expect(resolveModelContentType("part.stp?download=1")).toBe("model/step");
    expect(resolveModelContentType("payload.bin")).toBe("application/octet-stream");
    expect(resolveModelContentType("notes.txt")).toBe("application/octet-stream");
    expect(resolveAssetProcessingContentType("chair.obj")).toBe("model/obj");
  });

  it("normalizes STEP and IGES extension aliases to canonical source formats", () => {
    expect(resolveModelSourceFormat("C:\\models\\part.STP?download=1")).toBe("step");
    expect(resolveModelSourceFormat("models/part.igs#preview")).toBe("iges");
    expect(resolveModelSourceFormat("notes.txt")).toBeUndefined();
  });

  describe("model file references", () => {
    const formats = [
      ["gltf", "gltf", "model/gltf+json"],
      ["glb", "glb", "model/gltf-binary"],
      ["obj", "obj", "model/obj"],
      ["fbx", "fbx", "application/octet-stream"],
      ["step", "step", "model/step"],
      ["stp", "step", "model/step"],
      ["iges", "iges", "model/iges"],
      ["igs", "iges", "model/iges"],
      ["ifc", "ifc", "application/x-step"],
      ["usd", "usd", "application/octet-stream"],
      ["usda", "usda", "model/vnd.usda"],
      ["usdc", "usdc", "application/octet-stream"],
      ["usdz", "usdz", "model/vnd.usdz+zip"],
    ] as const;

    it.each(formats)("resolves actual %s basename extensions in both modes", (extension, format, mime) => {
      for (const mode of ["filename", "url"] as const) {
        for (const prefix of ["", "models.obj/", "C:\\models.gltf\\"]) {
          const name = `${prefix}chair.${extension.toUpperCase()}`;
          expect(resolveModelSourceFormat(name, mode)).toBe(format);
          expect(resolveModelContentType(name, mode)).toBe(mime);
        }
      }
    });

    it.each([
      "", "obj", "gltf", "stp", "constructor", "__proto__", ".obj", ".GLB",
      "chair.", "chair..", "chair.constructor", "chair.__proto__", "chair.toString",
      "models.obj/chair", "models.obj/", "C:\\models.glb\\chair", "chair.obj/child",
      "chair.unknown", "chair.obj.backup",
    ])("rejects unsupported or absent basename extension: %s", (name) => {
      for (const mode of ["filename", "url"] as const) {
        expect(resolveModelSourceFormat(name, mode)).toBeUndefined();
        expect(resolveModelContentType(name, mode)).toBe("application/octet-stream");
      }
    });

    it.each([
      ["models/chair#final.glb", "glb", "model/gltf-binary"],
      ["chair?draft.OBJ", "obj", "model/obj"],
      ["models#archive/part?draft.STP", "step", "model/step"],
      ["C:\\models\\part#draft.IGS", "iges", "model/iges"],
    ] as const)("preserves literal question/hash filename %s", (name, format, mime) => {
      expect(resolveModelSourceFormat(name, "filename")).toBe(format);
      expect(resolveModelContentType(name, "filename")).toBe(mime);
    });

    it.each([
      ["chair.glb?download=1#preview", "glb", "model/gltf-binary"],
      ["models/part.igs#preview.obj", "iges", "model/iges"],
      ["https://models.obj/chair.GLTF?download=1#preview", "gltf", "model/gltf+json"],
      ["//models.obj/chair.stp?download=1", "step", "model/step"],
      ["file:///models/part.igs#preview", "iges", "model/iges"],
    ] as const)("preserves default and explicit URL handling: %s", (name, format, mime) => {
      expect(resolveModelSourceFormat(name)).toBe(format);
      expect(resolveModelSourceFormat(name, "url")).toBe(format);
      expect(resolveModelContentType(name)).toBe(mime);
      expect(resolveModelContentType(name, "url")).toBe(mime);
    });

    it.each([
      "https://models.obj", "https://models.glb?download=1", "//models.obj",
      "https://chair.obj@example.invalid/", "https://example.invalid/download?file=chair.obj",
      "https://example.invalid/#chair.glb", "https://[invalid/chair.obj",
      "https://example.invalid/chair%2Eobj", "https://example.invalid/chair.obj/",
    ])("does not infer extensions from URL authority, suffixes or malformed URLs: %s", (url) => {
      expect(resolveModelSourceFormat(url)).toBeUndefined();
      expect(resolveModelContentType(url)).toBe("application/octet-stream");
    });

    it("distinguishes literal suffixes from URL suffixes explicitly", () => {
      expect(resolveModelSourceFormat("chair.obj?draft.glb", "filename")).toBe("glb");
      expect(resolveModelContentType("chair.obj?draft.glb", "filename")).toBe("model/gltf-binary");
      expect(resolveModelSourceFormat("chair.obj?draft.glb")).toBe("obj");
      expect(resolveModelContentType("chair.obj?draft.glb")).toBe("model/obj");
      expect(resolveModelSourceFormat("chair.obj?download=1", "filename")).toBeUndefined();
      expect(resolveModelContentType("chair.obj?download=1", "filename")).toBe("application/octet-stream");
    });

    it("keeps MTL auxiliary-only and preserves non-model media mappings", () => {
      expect(resolveModelSourceFormat("chair#draft.MTL", "filename")).toBeUndefined();
      expect(resolveModelContentType("chair#draft.MTL", "filename")).toBe("model/mtl");
      expect(resolveModelContentType("texture#draft.PNG", "filename")).toBe("image/png");
      expect(resolveModelContentType("texture?draft.JPG", "filename")).toBe("image/jpeg");
      expect(resolveModelContentType("payload#draft.BIN", "filename")).toBe("application/octet-stream");
    });

    it("rejects an invalid reference kind without echoing caller data", () => {
      const invalidKind = "untrusted-mode" as ModelFileReferenceKind;
      expect(() => resolveModelSourceFormat("chair.obj", invalidKind)).toThrow("Invalid model file reference kind.");
      expect(() => resolveModelContentType("chair.obj", invalidKind)).toThrow("Invalid model file reference kind.");
    });
  });

  describe("model conversion identity validation", () => {
    const validInput = {
      assetId: "Asset:Model_1.0-2",
      sourceFormat: "obj",
      targetFormat: "glb",
      targetRuntime: "gpu-shared",
      faultToleranceMode: "fail-closed",
      resourcePackagingPolicy: "embedded",
    } as const;
    const call = (input: unknown) => createModelConversionProcessingPlan(input as CreateModelConversionProcessingPlanInput);
    const idError = new TypeError("Model conversion asset ID is invalid.");

    it.each([
      ["undefined", undefined], ["null", null], ["true", true], ["false", false],
      ["number", 123], ["zero", 0], ["NaN", NaN], ["Infinity", Infinity],
      ["bigint", 123n], ["array", ["asset"]], ["empty array", []],
      ["object", {}], ["boxed string", new String("asset")], ["symbol", Symbol("asset")],
    ] as const)("rejects non-string assetId: %s", (_name, assetId) => {
      expect(() => call({ ...validInput, assetId })).toThrow(idError);
    });

    it.each([
      ["undefined", undefined], ["null", null], ["string", "asset"],
      ["number", 123], ["boolean", true], ["array", []], ["symbol", Symbol("input")],
    ] as const)("rejects malformed input record: %s", (_name, input) => {
      expect(() => call(input)).toThrow(new TypeError("Model conversion input is invalid."));
    });

    it("rejects a missing assetId and JSON-derived malformed identities", () => {
      const { assetId: _assetId, ...missingId } = validInput;
      expect(() => call(missingId)).toThrow(idError);
      for (const value of ["null", "false", "123", "[\"asset\"]", "{}"]) {
        expect(() => call(JSON.parse(JSON.stringify({ ...validInput, assetId: JSON.parse(value) })))).toThrow(idError);
      }
    });

    it("does not invoke throwing or side-effecting identity coercion hooks", () => {
      let calls = 0;
      const identities: readonly unknown[] = [
        { toString() { calls++; throw new Error("synthetic caller marker"); } },
        { toString() { calls++; return "asset"; } },
        { [Symbol.toPrimitive]() { calls++; return "asset"; } },
      ];
      for (const assetId of identities) expect(() => call({ ...validInput, assetId })).toThrow(idError);
      expect(calls).toBe(0);
    });

    it.each(["A", "0", "Asset:Model_1.0-2", "A".repeat(128)])("preserves valid primitive identity and immutable plans: %s", (assetId) => {
      const plan = call({ ...validInput, assetId });
      expect(plan.assetId).toBe(assetId);
      expect(typeof plan.assetId).toBe("string");
      expect(Object.isFrozen(plan)).toBe(true);
      expect(Object.isFrozen(plan.steps)).toBe(true);
      expect(plan.steps.every(Object.isFrozen)).toBe(true);
      expect(Reflect.set(plan, "assetId", "changed")).toBe(false);
      expect(plan.assetId).toBe(assetId);
    });

    it.each(["", "A".repeat(129), " asset", "asset ", "../asset", ".asset", "_asset", "asset/name", "asset?name", "asset#name", "mødel"])("preserves identifier length/character rejection: %s", (assetId) => {
      expect(() => call({ ...validInput, assetId })).toThrow(idError);
    });

    it("bounds an identity getter failure without exposing its error", () => {
      const input = { ...validInput };
      Object.defineProperty(input, "assetId", { get() { throw new Error("synthetic caller marker"); } });
      expect(() => call(input)).toThrow(idError);
    });

    it("retains the single validated primitive identity when a getter changes", () => {
      let reads = 0;
      const input = { ...validInput };
      Object.defineProperty(input, "assetId", { get() { reads++; return reads === 1 ? "asset" : ["mutable"]; } });
      const plan = call(input);
      expect(reads).toBe(1);
      expect(plan.assetId).toBe("asset");
      expect(typeof plan.assetId).toBe("string");
      expect(Object.isFrozen(plan)).toBe(true);
    });
  });

  it("rejects malformed default plan IDs without coercion", () => {
    let calls = 0;
    const coercible = { toString() { calls++; return "asset"; } };
    for (const id of ["Bad ID", "", "-asset", "A".repeat(129), null, 42, ["asset"], coercible]) {
      expect(() => createDefaultProcessingPlan(id as string)).toThrow(TypeError);
    }
    expect(calls).toBe(0);
  });

  it("preserves valid default plan IDs at the conversion planner boundaries", () => {
    for (const id of ["0", "Asset:Model_1.0-2", "A".repeat(128)]) {
      expect(createDefaultProcessingPlan(id).assetId).toBe(id);
    }
  });

  it("prevents consumers from changing any default processing step", () => {
    const plan = createDefaultProcessingPlan("asset");
    for (const step of plan.steps) {
      expect(Object.isFrozen(step)).toBe(true);
      expect(Reflect.set(step, "required", false)).toBe(false);
    }
    expect(plan.steps.every((step) => step.required)).toBe(true);
    expect(createDefaultProcessingPlan("asset").steps).toEqual(plan.steps);
  });

  it("creates a complete default processing plan", () => {
    const plan = createDefaultProcessingPlan("eames-lounge-chair-ottoman");
    expect(plan.steps.map((step) => step.operation)).toEqual(ASSET_PROCESSING_OPERATIONS);
    expect(plan.steps.every((step) => step.required)).toBe(true);
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.steps)).toBe(true);
    expect(plan.targetRuntime).toBe("gpu-shared");
  });

  it("creates immutable multi-format processing plans with explicit runtime policy", () => {
    expect(MODEL_CONVERSION_OPERATIONS).toEqual([
      "validate-model",
      "convert-model",
      "tessellate-cad",
      "optimize-textures",
      "generate-lod",
      "generate-collision-proxy",
      "package-runtime",
    ]);

    const gltfPlan = createModelConversionProcessingPlan({
      assetId: "building-42",
      sourceFormat: "gltf",
      targetFormat: "glb",
      targetRuntime: "gpu-shared",
      faultToleranceMode: "fail-closed",
      resourcePackagingPolicy: "relative-package",
    });

    expect(gltfPlan).toMatchObject({
      assetId: "building-42",
      featureFlag: "gpu.model.conversion.enabled",
      sourceFormat: "gltf",
      targetFormat: "glb",
      targetRuntime: "gpu-shared",
      faultToleranceMode: "fail-closed",
      resourcePackagingPolicy: "relative-package",
    });
    expect(gltfPlan.steps.map((step) => step.operation)).toEqual([
      "validate-model",
      "convert-model",
      "optimize-textures",
      "generate-lod",
      "generate-collision-proxy",
      "package-runtime",
    ]);
    expect(Object.isFrozen(gltfPlan)).toBe(true);
    expect(Object.isFrozen(gltfPlan.steps)).toBe(true);
    expect(gltfPlan.steps.every(Object.isFrozen)).toBe(true);
  });

  it("includes CAD tessellation and rejects invalid conversion policy inputs", () => {
    const cadPlan = createModelConversionProcessingPlan({
      assetId: "building-42",
      sourceFormat: "ifc",
      targetFormat: "glb",
      targetRuntime: "game-runtime",
      faultToleranceMode: "continue-with-diagnostics",
      resourcePackagingPolicy: "manifest-referenced",
    });

    expect(cadPlan.steps.map((step) => step.operation)).toContain("tessellate-cad");
    expect(() => createModelConversionProcessingPlan({
      assetId: "../unsafe",
      sourceFormat: "ifc",
      targetFormat: "glb",
      targetRuntime: "game-runtime",
      faultToleranceMode: "fail-closed",
      resourcePackagingPolicy: "manifest-referenced",
    })).toThrow(/asset id/iu);
    expect(() => createModelConversionProcessingPlan({
      assetId: "building-42",
      sourceFormat: "unknown" as "ifc",
      targetFormat: "glb",
      targetRuntime: "game-runtime",
      faultToleranceMode: "fail-closed",
      resourcePackagingPolicy: "manifest-referenced",
    })).toThrow(/source format/iu);
  });

  it("extracts Mixamo animation metadata for renderer playback", () => {
    const metadata = extractMixamoAnimationMetadata(
      "female-basic-locomotion-walking",
      {
        nodes: [
          { name: "mixamorig:Hips" },
          { name: "mixamorig:LeftUpLeg" },
          { name: "mixamorig:RightArm" },
        ],
        accessors: [
          { max: [1.2] },
          { max: [2.4] },
        ],
        animations: [
          {
            name: "Walking",
            samplers: [{ input: 0 }, { input: 1 }],
            channels: [
              { sampler: 0, target: { node: 0, path: "translation" } },
              { sampler: 1, target: { node: 1, path: "rotation" } },
              { sampler: 1, target: { node: 2, path: "rotation" } },
            ],
          },
        ],
      },
      {
        movementCalibration: {
          motionMode: "calibrated-in-place",
          strideLength: 1.2,
          expectedSpeed: 1,
          footContactWindows: [[0.12, 0.28], [0.62, 0.78]],
          loopable: true,
          worldDisplacementAllowed: true,
        },
      },
    );

    expect(metadata).toMatchObject({
      clipId: "female-basic-locomotion-walking",
      durationMs: 2400,
      animatedNodeTargets: [
        "mixamorig:Hips",
        "mixamorig:LeftUpLeg",
        "mixamorig:RightArm",
      ],
      rootTranslation: true,
      skeletonCompatible: true,
      usableForFarmAdventure: true,
      movementProfile: {
        motionMode: "calibrated-in-place",
        durationMs: 2400,
        rootTranslationDistance: 0,
        expectedSpeed: 1,
        strideLength: 1.2,
        footContactWindows: [[0.12, 0.28], [0.62, 0.78]],
        verticalBounds: [0, 0],
        loopable: true,
        worldDisplacementAllowed: true,
        footSlideTolerance: 0.05,
      },
    });
  });

  it("keeps farm adventure clip ids explicit and detects incompatible skeletons", () => {
    expect(MIXAMO_FARM_ADVENTURE_CLIP_IDS).toContain("farming-watering");
    expect(isMixamoFarmAdventureClipId("gestures-basic-happy-hand-gesture")).toBe(true);
    expect(isMixamoFarmAdventureClipId("gestures-basic-acknowledging")).toBe(false);

    const metadata = extractMixamoAnimationMetadata(
      "farming-watering",
      {
        nodes: [{ name: "OtherRig:Hips" }],
        accessors: [{ max: [1] }],
        animations: [
          {
            samplers: [{ input: 0 }],
            channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
          },
        ],
      },
    );

    expect(metadata.rootTranslation).toBe(false);
    expect(metadata.skeletonCompatible).toBe(false);
    expect(metadata.usableForFarmAdventure).toBe(false);
  });

  it("quarantines invalid clips and marks stationary actions as non-displacing", () => {
    const stationary = extractMixamoAnimationMetadata(
      "farming-watering",
      {
        nodes: [{ name: "mixamorig:Hips" }],
        accessors: [{ max: [1.6] }, { min: [0, 0, 0], max: [0.01, 0.02, 0.01] }],
        animations: [
          {
            samplers: [{ input: 0, output: 1 }],
            channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
          },
        ],
      },
      {
        movementCalibration: {
          motionMode: "stationary",
          worldDisplacementAllowed: false,
          footSlideTolerance: 0.03,
        },
      },
    );

    expect(stationary.movementProfile.motionMode).toBe("stationary");
    expect(stationary.movementProfile.worldDisplacementAllowed).toBe(false);
    expect(stationary.movementProfile.rootTranslationDistance).toBeLessThan(0.02);
    expect(stationary.usableForFarmAdventure).toBe(true);

    const invalid = extractMixamoAnimationMetadata(
      "gestures-basic-happy-hand-gesture",
      {
        nodes: [{ name: "mixamorig:Hips" }],
        accessors: [{ max: [1] }],
        animations: [
          {
            samplers: [{ input: 0 }],
            channels: [{ sampler: 0, target: { node: 0, path: "rotation" } }],
          },
        ],
      },
      {
        movementCalibration: {
          motionMode: "invalid",
          quarantineReason: "gesture pack hips baseline is incompatible with Peasant Girl",
        },
      },
    );

    expect(invalid.usableForFarmAdventure).toBe(false);
    expect(invalid.quarantineReason).toMatch(/incompatible/u);
    expect(invalid.movementProfile.motionMode).toBe("invalid");
  });

  it("extracts GLB material and texture quality metadata for professional characters", () => {
    const metadata = extractGltfMaterialTextureMetadata(texturedSkinnedDocument);

    expect(metadata).toMatchObject({
      materialCount: 1,
      textureCount: 2,
      imageCount: 2,
      embeddedImageCount: 2,
      baseColorTextureCount: 1,
      normalTextureCount: 1,
      meshPrimitiveCount: 1,
      skinnedPrimitiveCount: 1,
      uvPrimitiveCount: 1,
      normalPrimitiveCount: 1,
      hasSkin: true,
      maxJointCount: 69,
      hasBaseColorTexture: true,
      hasNormalTexture: true,
      hasUv: true,
      hasNormals: true,
      missingTextureReferences: [],
    });

    const validation = validateProfessionalCharacterAsset("peasant-girl", texturedSkinnedDocument);
    expect(validation.valid).toBe(true);
    expect(validation.metadata.maxJointCount).toBe(69);
  });

  it("rejects professional character assets without UVs, skinning, or texture buffers", () => {
    const validation = validateProfessionalCharacterAsset("broken-character", {
      materials: [
        {
          pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
          normalTexture: { index: 1 },
        },
      ],
      textures: [{ source: 0 }, { source: 1 }],
      images: [{ bufferView: 0 }, { bufferView: 3 }],
      bufferViews: [{ byteLength: 128 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      skins: [],
    });

    expect(validation.valid).toBe(false);
    expect(validation.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "required", path: "$.skins" }),
        expect.objectContaining({ code: "required", path: "$.meshes[*].primitives[*].attributes.TEXCOORD_0" }),
        expect.objectContaining({ code: "required", path: "$.meshes[*].primitives[*].attributes.NORMAL" }),
        expect.objectContaining({ code: "missing-reference", path: "$.materials[0].normalTexture" }),
      ]),
    );
  });

  it("reports missing base-color texture buffers and absent authored textures", () => {
    const missingBuffer = validateProfessionalCharacterAsset("missing-diffuse-buffer", {
      materials: [
        {
          pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
        },
      ],
      textures: [{ source: 0 }],
      images: [{ bufferView: 1 }],
      bufferViews: [],
      meshes: [
        {
          primitives: [
            {
              attributes: {
                NORMAL: 1,
                TEXCOORD_0: 2,
                JOINTS_0: 3,
                WEIGHTS_0: 4,
              },
            },
          ],
        },
      ],
      skins: [{ joints: [0, 1, 2] }],
    });

    expect(missingBuffer.valid).toBe(false);
    expect(missingBuffer.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "required",
          path: "$.materials[*].normalTexture",
        }),
        expect.objectContaining({
          code: "missing-reference",
          path: "$.materials[0].pbrMetallicRoughness.baseColorTexture",
        }),
      ]),
    );

    const absentTexture = validateProfessionalCharacterAsset("untextured-character", {
      meshes: [{ primitives: [{ attributes: { NORMAL: 1, TEXCOORD_0: 2, JOINTS_0: 3, WEIGHTS_0: 4 } }] }],
      skins: [{ joints: [0, 1, 2] }],
    });

    expect(absentTexture.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "required", path: "$.materials[*].pbrMetallicRoughness.baseColorTexture" }),
        expect.objectContaining({ code: "required", path: "$.materials[*].normalTexture" }),
      ]),
    );
  });

  it("accepts root-authored travel metadata and rejects calibrated in-place movement", () => {
    const rootAuthored = extractMixamoAnimationMetadata(
      "female-basic-locomotion-walking",
      {
        nodes: [{ name: "mixamorig:Hips" }],
        accessors: [
          { max: [1.2] },
          { min: [0, 0, 0], max: [0, 0, 2.4] },
        ],
        animations: [
          {
            samplers: [{ input: 0, output: 1 }],
            channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
          },
        ],
      },
    );

    expect(validateProfessionalRootMotionProfile(rootAuthored)).toEqual([]);

    const calibrated = extractMixamoAnimationMetadata(
      "female-basic-locomotion-walking",
      {
        nodes: [{ name: "mixamorig:Hips" }],
        accessors: [{ max: [1.2] }],
        animations: [
          {
            samplers: [{ input: 0 }],
            channels: [{ sampler: 0, target: { node: 0, path: "rotation" } }],
          },
        ],
      },
      {
        movementCalibration: {
          motionMode: "calibrated-in-place",
          strideLength: 1,
          worldDisplacementAllowed: true,
        },
      },
    );

    expect(validateProfessionalRootMotionProfile(calibrated)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "required", path: "$.movementProfile.rootTranslationDistance" }),
        expect.objectContaining({ code: "invalid-value", path: "$.movementProfile.motionMode" }),
      ]),
    );
  });

  it("rejects root-motion clips that cannot displace or exceed foot-slide tolerance", () => {
    const rootAuthored = extractMixamoAnimationMetadata(
      "female-basic-locomotion-walking",
      {
        nodes: [{ name: "mixamorig:Hips" }],
        accessors: [
          { max: [1.2] },
          { min: [0, 0, 0], max: [0, 0, 2.4] },
        ],
        animations: [
          {
            samplers: [{ input: 0, output: 1 }],
            channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
          },
        ],
      },
      {
        movementCalibration: {
          motionMode: "root-authored",
          worldDisplacementAllowed: false,
          footSlideTolerance: 0.2,
        },
      },
    );

    expect(validateProfessionalRootMotionProfile(rootAuthored)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "invalid-value", path: "$.movementProfile.worldDisplacementAllowed" }),
        expect.objectContaining({ code: "invalid-value", path: "$.movementProfile.footSlideTolerance" }),
      ]),
    );
  });

  it("validates textured grounded environment props", () => {
    const valid = validateEnvironmentPropAsset("farm-crate", texturedSkinnedDocument, {
      bounds: { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] },
      requireTexture: true,
      requireNormalTexture: true,
    });

    expect(valid.valid).toBe(true);

    const invalid = validateEnvironmentPropAsset("floating-tree", {
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      materials: [{}],
    }, {
      bounds: { min: [-1, 0.4, -1], max: [1, 3, 1] },
      requireTexture: true,
    });

    expect(invalid.valid).toBe(false);
    expect(invalid.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "required", path: "$.materials[*].pbrMetallicRoughness.baseColorTexture" }),
        expect.objectContaining({ code: "invalid-value", path: "$.bounds.min[1]" }),
      ]),
    );
  });

  it("rejects environment props without meshes, normal textures, or valid bounds", () => {
    const invalid = validateEnvironmentPropAsset("bad-prop", {
      materials: [
        {
          pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
          normalTexture: { index: 1 },
        },
      ],
      textures: [{ source: 0 }, { source: 1 }],
      images: [{ uri: "diffuse.png" }, { bufferView: 9 }],
      bufferViews: [],
      meshes: [],
    }, {
      bounds: { min: [1, 0, 1], max: [1, 0, 1] },
      requireTexture: true,
      requireNormalTexture: true,
    });

    expect(invalid.valid).toBe(false);
    expect(invalid.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "required", path: "$.meshes" }),
        expect.objectContaining({ code: "missing-reference", path: "$.materials[0].normalTexture" }),
        expect.objectContaining({ code: "invalid-value", path: "$.bounds" }),
      ]),
    );
  });
});
