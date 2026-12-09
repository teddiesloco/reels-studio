# Reverse-Angle Scene Plate Prompt Template (Anti-Mirroring Protocol)

The **#1 failure mode** when generating reverse-angle room backgrounds with AI image models is **horizontal mirroring** (the model flips the master room left-to-right instead of rotating the camera 180° to look at the opposite wall).

## 3 Non-Negotiable Anti-Mirroring Rules
1. **Lock Light Sources to Room Coordinates — NEVER Screen Left/Right:** Write *"warm amber light coming from the rainy window wall"* — NEVER copy *"light coming from screen-left"* from the master plate.
2. **Explicitly Name the Opposite Wall's Unique Landmarks:** Every wall in your 3D room should have distinct, non-duplicated landmarks (e.g., Wall Clock on West wall; Brass Sconce + Painting on East wall; Rainy Window on North wall).
3. **Never Use the Word "Mirror" or "Swap Left/Right":** Those words trigger literal pixel reflection. Always describe the **camera moving to the opposite side looking back across the room**.

## Drop-In Prompt Template

```text
Using the attached master scene plate strictly as the architectural, material, lighting, and color-stock anchor, generate the exact opposite reverse-angle view inside the SAME room (camera repositioned on the opposite side looking straight back across the room at eye level):

- Objects that were close to the foreground in the master plate now sit further back along the opposite edge.
- The previously off-camera wall behind the master viewpoint now becomes the primary background wall, displaying [UNIQUE OPPOSITE-WALL LANDMARKS, e.g. dark walnut wainscoting, vintage brass wall sconce, framed maritime painting].
- Strictly exclude landmarks that belong behind this new camera position ([LIST BEHIND-CAMERA LANDMARKS TO OMIT, e.g. zero wall clock in this view]).
- Keep wall woodwork, floor/furniture materials, era styling, and light-source coordinates in the room 100% consistent; re-project shadows naturally for the new camera angle.
- Empty architectural plate, zero people, zero animals, zero text.
```
