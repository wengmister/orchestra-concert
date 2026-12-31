/* Extend Menagerie's solver in the same translation unit so the browser can
 * excite the live string without exposing the Wire layout to JavaScript. */
#include "solver.c"

/* Release a triangular deflection from rest. Distance is measured from the
 * bridge, length ends at the nut or stopping finger. The two travelling
 * velocities are opposite halves of wave speed times displacement slope.
 * Add them to the existing waves so the bow and body still interact. */
void stream_pluck(Instrument *s, int string, double distance, double length, double pull) {
    if (string < 0 || string >= STRINGS) return;
    Wire *w = &s->wire[string];
    length = fmin(w->length, length);
    if (length <= 0. || distance <= 0. || distance >= length) return;
    double previous = 0.;
    for (unsigned k = 1; k <= w->nut; ++k) {
        double x = k / w->cells_per_m;
        double y = k == w->nut ? 0. : pull * fmax(0., fmin(x / distance, (length - x) / (length - distance)));
        double v = FS * (y - previous);  /* mesh rate is twice FS */
        w->up[(s->time - k) & MASK] -= v;
        w->down[(s->time + k) & MASK] += v;
        previous = y;
        if (x >= length) break;
    }
}
