# Furniture layout

Users forgive a plain sofa. They do not forgive a chair behind the sofa, a seat facing a wall, or a table in the way to the kitchen.

## Start from the architect

If the plan shows furniture, begin with that arrangement. Someone thought about it, and the user has seen it. Deviate only with a reason you can name.

If the furniture is bought, only position and rotation are yours. If a piece does not fit, say so with the numbers.

## Numbers

| What | Good | Least |
|---|---|---|
| Main route through a room, door to door | 90 cm | 75 cm |
| Side route, around a bed | 70 cm | 55 cm |
| In front of a kitchen worktop | 110 cm | 90 cm |
| Pull-out behind a dining chair | 75 cm | 45 cm, if nobody passes behind |
| Sofa to coffee table | 40 to 45 cm | 30 cm |
| Sofa to TV | 2.5 to 3.5 m | 2 m |
| Curtain, from the wall | 10 cm | |

## Check

`node layout.mjs plan.js layout.svg` measures the widest circle that can roll along each route, legroom, pull-out, overlaps, and seats that face a wall. `plan.py pages layout.svg work/layout` turns the drawing into a picture. The width test is a flood fill over a distance field and a search for the largest radius that still arrives. Write the routes down for the property: entrance to kitchen, to the sofa, to each bedroom, to the terrace door.

Mark dining chairs with `pull` and their table with `under`, or the table counts as an obstacle for their legs.

Traps that made the numbers lie:

- A route measured to the middle of a sliding door of which only one half opens. Route to the half that opens.
- A route that starts or ends next to a wall. The circle cannot be wider than twice that distance, so every layout looks equally bad.
- One wrong rectangle. A worktop drawn across the opening of a corridor capped every result at 65 cm. If all layouts give the same number, suspect the plan.
- Rotated bounding boxes. Test turned rectangles, not the axis-parallel box around them.

## Then look

Numbers do not know what a room is for. Open the drawing, a view from above and a view from the door, and ask:

- Do seats face each other, the view or the TV? Does any turn its back to the room?
- Is anything behind the sofa that nobody would put there?
- Could you carry a pan from the kitchen to the table?
- Does the first view through the door look inviting? That is the first picture of the app and of the film.
- Is the rug under at least the front legs of the seats, and centred on the group?

To search for a layout: write 5 to 10 arrangements by hand, each with an idea behind it, let the check rank them, look at the best three drawings side by side. A random search finds arrangements that pass all numbers and look mad.

Fix the layout before the final light. Every moved piece makes its light map worthless.
