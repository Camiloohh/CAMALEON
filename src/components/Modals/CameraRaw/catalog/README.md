# Calibration data

The three JSON files here are adapted from the [Lensfun database](https://github.com/lensfun/lensfun/tree/f6becae1fff2016dd4efeaef9373b4d43b995a4c/data/db) by the Lensfun contributors. They remain under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). This license concerns the data.

Rebuild with `python3 scripts/build-lens-catalog.py /path/to/lensfun/data/db` at the linked revision. The conversion selects camera crop factors and centered rectilinear lens calibrations, splits the catalog alphabetically, and expresses poly3 as PTLens coefficients. Each lens row contains model, calibration crop factor, aspect ratio and measured [focal length, a, b, c] samples. The editor interpolates between samples. See [Lensfun distortion models](https://lensfun.github.io/calibration-tutorial/lens-distortion.html).
