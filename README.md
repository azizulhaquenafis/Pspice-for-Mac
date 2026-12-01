# OpenSpice Schematics

OpenSpice is a free browser-based SPICE circuit simulator by Azizul Haque Nafis. Draw schematics, write SPICE netlists, and plot results from ngspice, which runs on your device using WebAssembly. The editor was inspired by the PSpice Schematics workflow and runs on macOS in a browser.

[Open the simulator](https://nafis.is-a.dev/openspice/) · [Follow the getting-started guide](https://nafis.is-a.dev/openspice/guide/) · [Read the project overview](https://nafis.is-a.dev/projects/openspice/)

## Run
Requirements for local development are Node 20+ and npm.

    npm ci
    npm run dev        # open http://127.0.0.1:5173
    npm test           # reference + unit tests (uses real ngspice)

Install native ngspice for optional numerical cross-checks. Set `NGSPICE_BIN=/path/to/ngspice` to use a specific binary.

See PROJECT_SPEC.md, ARCHITECTURE.md, FEATURE_MATRIX.md, KNOWN_ISSUES.md.
Not affiliated with Cadence, OrCAD or MicroSim. ngspice is BSD-3-Clause licensed.
