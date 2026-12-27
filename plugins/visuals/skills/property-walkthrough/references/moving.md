# Cameras, walking, people

## Three ways to look

| Mode | Values that felt right |
|---|---|
| Walk (first person) | eye 1.62 m, vertical field of view 57 to 62°, 1.35 m/s, body radius 18 to 19 cm |
| Follow (a resident) | orbit at 3 to 6 m, looks at the chest, walls between are lowered |
| Overview | field of view 32 to 34°, further away. A long lens looks like a model, a wide one like a security camera |

- **Keep walls upright.** Small looks up and down shift the picture instead of tilting the camera, as architectural photographers do (`cam.shift` in `example/src/main.js`). Only beyond about 11° really tilt.
- Dragging: some people expect to drag the world, others the camera. Both groups say the other way is "inverted". Offer a switch in the settings, for both axes.
- Fly between modes in about 0.8 seconds; never cut.
- Offer clicking on the floor to walk there. Many visitors never touch WASD. On a phone it is the only way.
- The first view through the door is the most important picture of the app. Choose start point and direction by hand.

## Collisions and finding the way

- Everything solid is a turned rectangle on the floor. `push()` in the example returns how far a circle has to move to get out. Apply it up to four times per step and the person slides along walls and furniture by itself.
- Low and flat things do not count (rugs), nor do things that hang high. Chair legs: use the whole chair.
- Finding a way: a grid of 8 cm, A*, then remove every point that can be skipped in a straight free line. Keep only cells connected to the entrance; otherwise a click behind the sofa sends people into a wall.
- Doors open when somebody comes near, and count as solid in their current position.
- Clicking on furniture finds the nearest free cell around it.

## Camera in follow mode

- Pull the camera in when something is between it and the person, with a margin in front of curtains and walls so that it never looks at the inside of cloth.
- If there is no room behind the person, rise above instead of zooming into the neck.
- Test it with a sweep, not by hand: 9 places × 24 directions × 4 heights × 3 distances = 2,592 views, and in each a line from the camera to chest and face against all walls at their current height. The goal is zero blocked.

## Sitting

Simple, and people love it: sofa, chairs, bed, also the toilet, whose lid opens first.

- Every seat stores height, depth and direction. Try several places to approach from; one is usually blocked by a table.
- Walk there, turn, blend to the sitting animation, move the hips to the seat. In first person only the camera goes down to about 1.15 m.
- Stand up on any movement key, and back to where one came from.
- Every seat in every design must be reachable. Test that in a loop.

## Residents

- Rigged people with a free licence are rare. Microsoft Rocketbox (MIT) has people and animations as FBX. Convert with Blender to GLB once.
- **Animations and characters often have different rest poses.** Copying bone rotations makes arms stick out. Copy the *world* rotation of each bone frame by frame, keep the character's own bone lengths, take the hip's position from the clip:

```python
for bone in armature.data.bones:                        # parents first
    base = pose[parent] @ rest[parent].inverted() @ rest[bone] if parent else rest[bone]
    world = to_character_space @ clip_pose_bone.matrix  # includes the motion of the clip's armature object
    place = world.translation if bone is hip else base.translation
    pose[bone] = Matrix.Translation(place) @ world.to_quaternion().to_matrix().to_4x4()
    local = base.inverted() @ pose[bone]                # key this one; negate the quaternion if it flips sign against the last frame
```

- Take the forward drift out of a walking clip and measure it: that is the speed at which the feet do not slide (1.3 to 1.4 m/s).
- Light people from the coarse light grid, smoothed over about 0.1 s, and give them a soft dark spot on the floor under each foot.
- Hair is the weak point: a shiny solid shell looks like a helmet. Matte, with a painted scalp below and strips above. Expect criticism of faces anyway, and offer "nobody" as an option.
