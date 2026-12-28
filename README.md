# Endurowits

A 3D motorcycle game and riding school for phones and tablets. Ten levels lead from the first
clutch release to an enduro ride over a mountain pass, set in a miniature Carinthia.

Plain ES modules and WebGL 2. No dependencies, no build step, no external requests.

## Run

```sh
npm start    # http://localhost:8080
npm test     # physics checks, plus a scripted rider on every route
```

To test on a phone, open `http://<your computer's IP>:8080` in the same network.

## Controls

| Action | Touch | Keyboard |
| --- | --- | --- |
| Throttle | Gas | W or ↑ |
| Gentle throttle | Gas, a little | F |
| Steer | Stick left, right | A, D or ← → |
| Both brakes | Front and Rear | S or ↓ |
| Front brake, rear brake | Front, Rear | L, J |
| Weight forward, back | Stick up, down | I, K |
| Stand or sit | Stand | Space |
| Clutch | Touch pulls it in, slide down to let it out | Hold C or Shift. Let go and it eases out |
| Gear up, down | + and − | E, Q |
| Back to the trail | Arrow button | R |
| Camera, restart, sound | Camera button, pause menu | V, T, M |
| Pause, key list, confirm | Pause button | P or Esc, H, Enter |

The keys use their position on the keyboard and sit in the same place on German and English layouts.

## Code

| File | Contents |
| --- | --- |
| `src/world.js` | Erosion noise, simulated rain, lake, trails found by A* and cut into the terrain, forest |
| `src/physics.js` | Suspension, engine, clutch, gearbox, tyres, weight shift, assists, crashes |
| `src/lessons.js` | The ten levels, coaching texts and scoring |
| `src/shaders.js` | PBR materials, waves, atmosphere, volumetric clouds, motion blur, grading |
| `src/render.js` | Render passes and five quality levels |
| `src/meshes.js`, `src/rig.js` | Bikes, rider, props and their movement |
| `src/input.js`, `src/audio.js`, `src/main.js` | Touch controls, engine sound, game loop and menus |

To add a level, add an entry to `LEVELS` in `src/lessons.js`. Bikes are defined in `BIKES` in
`src/physics.js`. Graphics adapt to the frame rate and can be fixed in the pause menu.

## Deploy

`.github/workflows/deploy.yml` tests every push to `main` and copies the site over SSH.
Until the secrets exist, the upload is skipped. Add them under Settings, Secrets and variables, Actions:

| Secret | Example |
| --- | --- |
| `HETZNER_HOST` | `example.your-server.de` |
| `HETZNER_USER` | SSH user |
| `HETZNER_SSH_KEY` | Private key of a key pair made only for this |
| `HETZNER_KNOWN_HOSTS` | Output of `ssh-keyscan -p <port> <host>`, checked against your server |
| `HETZNER_PATH` | Folder for the game, such as `/home/user/public_html/enduro` |

If SSH does not use port 22, set the variable `HETZNER_PORT`. The upload never deletes files on the server.

## Safety

The coaching follows common riding-school practice, but it is a game. It does not replace training
with a certified instructor and full protective gear.

## License

MIT, see [LICENSE](LICENSE).
