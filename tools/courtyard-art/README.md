# Approved courtyard, round six

These are frozen inputs from the approved courtyard study of 3 December 2026.
`ground.png`, `scene.json`, and the four `*-source.png` files preserve that study's source bytes.
The ground includes the repaired doorway surround and the original round-one floor.
The door, bench, plate and lamp remain separate objects.
No new artwork or reusable tiles were produced for this integration.

Run `python3 tools/export-courtyard.py` to regenerate the courtyard map and its images in `src/assets/plaza-art/`.
The exporter packages the flattened ground on the existing Tiled grid without changing its pixels.
It resizes props once to their native scene dimensions, preserving nearest-neighbor pixels when the camera enlarges them.
Its sampling tie rule matches the approved Chrome demo: use the lower source pixel at an exact tie.
The map's `generatedBy` property identifies the exporter.
Do not edit its generated files directly.

The scene rule is `scale(y) = 1.1 * (y - 46) / 186`, where `y` is the ground-contact row.
Below row 232 the scale stays at 1.1, so the walker never draws larger than the approved study showed it.
The map stores its three parameters as `depthHorizon`, `depthReferenceRow`, and `depthReferenceScale`.
Scenes without those properties keep a fixed scale.
The walker has source cells of 64 by 64 pixels and a foot anchor at row 61.
Rounded cell sizes are 35 pixels at row 139 and 70 pixels at row 232.
Phaser caches these native-sized frames before camera enlargement.
The courtyard disables Phaser's Canvas `roundPixels` behavior because it adds half a source pixel to sprite dimensions.
Drawing positions and foot anchors are rounded explicitly instead.

`src/assets/plaza-art/walker-approved.png` is the byte-identical approved `website-sprites-v1/board/r2/avatar-sheet.png`.
Its four rows face down, left, right and up.
Each row contains idle, stride A, passing, and stride B drawings.
The walking sequence is stride A, passing, stride B, passing, with 180 milliseconds per frame.
`src/assets/plaza-art/walker-approved-run.png` preserves the approved round-three `website-run-frames/board/run-sheet.png` bytes.
Its four rows use the same direction order, with eight running frames per row played in numerical order at 16 frames per second.
Running retains the 102-pixel-per-second movement speed and shares walking's depth rule and ground anchor.
The source already lifts airborne poses above row 61, so the game must not realign individual frames to their visible feet.
The study and university courtyard retain their existing walker art.
`tools/check-courtyard.py` pins the approved sheet checksum and checks the exported art.
`tools/check-courtyard-browser.js` checks movement, depth, lamp order, interactions, and unchanged study behavior in the built game.

[Tiled's JSON documentation](https://doc.mapeditor.org/en/stable/reference/json-map-format/) defines map properties, tile layers and image collections.
[Phaser's component documentation](https://docs.phaser.io/phaser/concepts/gameobjects/components) describes display size, origin and depth ordering.
[Phaser's animation documentation](https://docs.phaser.io/phaser/concepts/animations) defines explicit texture-and-frame sequences.
Phaser 4.2.1's installed `CanvasRenderer.batchSprite` documents the rounding behavior through its implementation.
[Pillow's drawing documentation](https://pillow.readthedocs.io/en/stable/reference/ImageDraw.html) defines the inclusive shadow rectangle endpoints.
