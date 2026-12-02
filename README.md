# Spore Floor

A drag-and-drop house layout editor in the spirit of draw.io. Drag rooms, furniture,
doors and windows onto a snap-to grid, then drag property chips onto them to set the
flooring, paint and materials. **Walls are generated from your rooms — you never draw
one.**

![The Spore Floor editor showing a two-storey house plan](docs/screenshot-plan.png)

Plain HTML, CSS and JS. No build step, no framework, no backend, no tracking. Open
`index.html` and it runs. Your plan is saved in the browser.

## What you can do

- **Drag in rooms** — 24 types from a blank room to a garage, each with a sensible
  default size, flooring and paint.
- **Furnish it** — 48 top-down furniture and fixture shapes, restyleable by material.
- **Place doors and windows** — they snap onto the nearest wall, square up to it, and
  swing to whichever side you drop them on.
- **Let the walls draw themselves** — derived from your rooms, 4″ thick, and a wall
  vanishes on its own where two rooms of the same type meet.
- **Override any wall** — every neighbouring room is listed in the room panel, each
  with an Auto / Wall / Open control.
- **Cut 45° corners** — clip a corner and the walls, doors and joins follow.
- **Build storeys** — add and name floors, and ghost the floor below to line rooms up
  between levels.
- **Measure as you go** — live width and height in inches and feet-inches.
- **Take it with you** — export to PNG, SVG or JSON, and load a plan back in.

![A room selected, showing live dimensions and the room panel](docs/screenshot-detail.png)

## Running it

There is nothing to build.

```sh
python3 -m http.server 8080     # then http://localhost:8080/
```

Opening `index.html` directly works too, or run it in a container:

```sh
docker compose up -d --build    # then http://localhost:8080/
```

On Proxmox VE, `deploy/proxmox-lxc.sh` creates a container and provisions it. Run it
on the host as root:

```sh
./deploy/proxmox-lxc.sh --ip 10.0.0.50/24 --gw 10.0.0.1 --nameserver 10.0.0.1
```

Without `--ip` it uses DHCP. `--help` lists the rest, including `--existing ID` to
provision a container that already exists, and `--local` to install on the machine
you are already on.

## License

[Unlicense](LICENSE) — public domain. Copy it, modify it, sell it, do whatever you
like. No attribution required, no warranty given.

Working on the code? See [AGENTS.md](AGENTS.md).
