/* sim.c - CATAN bot-vs-bot playtest lab.  See README.md.
 *
 *   gcc -O3 -march=native -ffast-math -o sim sim.c -lm
 *   ./sim boards.txt games_per_board seed [players] > per_board.csv
 *
 * Every seat is played by the same heuristic bot, so any difference between
 * seats comes from the board and the seat order, not from skill.
 */
#define _GNU_SOURCE
#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#define MAXP 6
#define MAXH 40
#define MAXV 100
#define MAXE 140
#define likely(x) __builtin_expect(!!(x), 1)
#define unlikely(x) __builtin_expect(!!(x), 0)

enum { WOOD, BRICK, SHEEP, WHEAT, ORE, DESERT };
enum { KNIGHT, VPCARD, ROADB, PLENTY, MONO };

typedef float v8 __attribute__((vector_size(32)));
typedef int v8i __attribute__((vector_size(32)));

static int g_check = 0;      /* --check : verify the full state after every step */
static FILE *g_log = NULL;   /* --log F : event log for replay_check.py          */
static FILE *g_dump = NULL;  /* --dump F: openings and winners, for weight fits  */
static int g_turncap = 0;

static void die(const char *m) { fprintf(stderr, "sim: %s\n", m); exit(1); }
#define MUST(c, m) do { if (unlikely(!(c))) { fprintf(stderr, "RULE CHECK FAILED: %s (%s:%d)\n", m, __FILE__, __LINE__); abort(); } } while (0)

/* ------------------------------------------------------------------ rng */
typedef struct { uint64_t s; } Rng;
static inline uint64_t mix64(uint64_t z) {
  z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull;
  z = (z ^ (z >> 27)) * 0x94D049BB133111EBull;
  return z ^ (z >> 31);
}
static inline uint64_t rnd64(Rng *r) { return mix64(r->s += 0x9E3779B97F4A7C15ull); }
static inline uint32_t rndn(Rng *r, uint32_t n) { return (uint32_t)(((rnd64(r) >> 32) * (uint64_t)n) >> 32); }
static inline float rndf(Rng *r) { return (float)(rnd64(r) >> 40) * 0x1p-24f; }

/* ------------------------------------------------------- bot parameters */
typedef struct {
  /* opening: value of one or two settlements, in "pips" */
  float w[5];      /* intrinsic worth of a pip of each resource               */
  float alpha;     /* board scarcity: pip worth * (mean pips / pips of res)^a */
  float div[6];    /* bonus for covering n distinct resources                 */
  float num;       /* bonus per distinct number                               */
  float h3, h2, h2b; /* 3:1 harbor, 2:1 per own pip of that resource, 2:1 base */
  float scity, sroad; /* synergy min(wheat,ore), min(wood,brick)              */
  float start;     /* per starting card (tiles next to the 2nd settlement)    */
  float tau1, tau2, taur; /* softmax temperatures: 1st pick, 2nd pick, road   */
  float look;      /* weight of the look-ahead to the second pick             */
  float surv;      /* chance factor that a likely pick is still free (roads)  */
  /* plans */
  float bk[5];     /* basket of cards a typical win needs                     */
  float bkvp;      /* points that basket is worth                             */
  float hz;        /* expected rolls left at the start of the game            */
  float t0;        /* patience constant, in rolls                             */
  float ptq;       /* card value kept when surplus is swapped (player trades) */
  float blk;       /* how much of a robbed tile's income to count             */
  float pd, c0, c1, c00, c01; /* odds to get a spot: per road, rival on it / next to it */
  float dvp, army1, army2, army3, army4, dkn, drb, dyop, dmono; /* dev card worth */
  float lrv, lrk, lrp; /* longest road worth, discount per missing road, early-game discount */
  float winb;      /* bonus for a plan that ends the game                     */
  float tl;        /* cost of each bank-traded card                           */
  float cardv;     /* worth of one card (robber risk)                         */
  float stepv;     /* worth of a road as a share of its plan                  */
  float side;      /* threshold for side purchases                            */
  float monomin;   /* cards a monopoly must bring                             */
  float threat, own; /* robber: focus on the leader, dislike of own tiles     */
  float knmin;     /* play a knight when holding at least this many           */
  float trades;    /* max player trades per turn                              */
  float tradevp;   /* no trades with anyone at this many points               */
  float simple;    /* 1 = naive opening (raw pips only), for skill tests      */
} Params;

static Params PBASE = {
  .w = {0.84f, 0.85f, 0.88f, 1.24f, 1.19f},
  .alpha = 0.42f,
  .div = {0.f, 0.f, 3.0f, 5.5f, 7.1f, 8.2f},
  .num = 0.18f,
  .h3 = 1.86f, .h2 = 0.44f, .h2b = -0.28f,
  .scity = 0.63f, .sroad = 0.61f, .start = 1.f,
  .tau1 = 0.5f, .tau2 = 0.5f, .taur = 0.6f,
  .look = 0.6f, .surv = 0.6f,
  .bk = {5.f, 5.f, 6.f, 10.f, 10.f}, .bkvp = 8.f,
  .hz = 20.f, .t0 = 1.6f, .ptq = 0.30f, .blk = 0.35f,
  .pd = 0.92f, .c0 = 0.5f, .c1 = 1.0f, .c00 = 0.9f, .c01 = 0.95f,
  .dvp = 1.4f, .army1 = 1.5f, .army2 = 0.7f, .army3 = 0.4f, .army4 = 0.2f,
  .dkn = 0.15f, .drb = 0.45f, .dyop = 0.4f, .dmono = 0.5f,
  .lrv = 0.13f, .lrk = 0.85f, .lrp = 0.f, .winb = 4.f, .tl = 0.04f, .cardv = 0.12f,
  .stepv = 0.7f, .side = 0.f, .monomin = 5.f,
  .threat = 0.7f, .own = 3.f, .knmin = 2.f, .trades = 4.f, .tradevp = 8.f,
  .simple = 0.f,
};
static Params PV[2];   /* [0] = everyone, [1] = challenger in --ab tests */

typedef struct { const char *name; size_t off; int n; } PName;
#define P1(x) {#x, offsetof(Params, x), 1}
#define PN(x, n) {#x, offsetof(Params, x), n}
static const PName PNAMES[] = {
  PN(w, 5), P1(alpha), PN(div, 6), P1(num), P1(h3), P1(h2), P1(h2b), P1(scity), P1(sroad), P1(start),
  P1(tau1), P1(tau2), P1(taur), P1(look), P1(surv), PN(bk, 5), P1(bkvp), P1(hz), P1(t0), P1(ptq), P1(blk),
  P1(pd), P1(c0), P1(c1), P1(c00), P1(c01), P1(dvp), P1(army1), P1(army2), P1(army3), P1(army4),
  P1(dkn), P1(drb), P1(dyop), P1(dmono), P1(lrv), P1(lrk), P1(lrp), P1(winb), P1(tl), P1(cardv), P1(stepv),
  P1(side), P1(monomin), P1(threat), P1(own), P1(knmin), P1(trades), P1(tradevp), P1(simple),
};

/* "tau1=0.3,w0=1.2,div5=6" */
static void set_params(Params *p, const char *s) {
  char buf[4096]; snprintf(buf, sizeof buf, "%s", s);
  for (char *tok = strtok(buf, ","); tok; tok = strtok(NULL, ",")) {
    char *eq = strchr(tok, '='); if (!eq) die("bad parameter setting, want name=value");
    *eq = 0; float val = strtof(eq + 1, NULL); int ok = 0;
    for (size_t i = 0; i < sizeof PNAMES / sizeof *PNAMES && !ok; i++) {
      size_t L = strlen(PNAMES[i].name);
      if (PNAMES[i].n == 1 && !strcmp(tok, PNAMES[i].name)) { *(float *)((char *)p + PNAMES[i].off) = val; ok = 1; }
      else if (PNAMES[i].n > 1 && !strncmp(tok, PNAMES[i].name, L) && tok[L] >= '0' && tok[L] <= '9' && !tok[L + 1] && tok[L] - '0' < PNAMES[i].n) {
        ((float *)((char *)p + PNAMES[i].off))[tok[L] - '0'] = val; ok = 1; }
    }
    if (!ok) { fprintf(stderr, "unknown parameter %s\n", tok); exit(1); }
  }
}

/* ---------------------------------------------------------------- board */
typedef struct {
  char id[64];
  int big, nh, nv, ne;
  int8_t hq[MAXH], hr[MAXH];
  uint8_t hres[MAXH], hnum[MAXH], hpip[MAXH], hv[MAXH][6];
  int8_t vx[MAXV], vy[MAXV], vharb[MAXV];
  uint8_t vdeg[MAXV], vv[MAXV][3], ve[MAXV][3], vnh[MAXV], vh[MAXV][3];
  uint8_t ev[MAXE][2], enh[MAXE];
  uint8_t nn[13], nhx[13][MAXH];
  int rob0;                       /* robber start: a desert, or -1 */
  uint16_t vnum[MAXV]; uint8_t vres[MAXV], vpip[MAXV][8];
  v8 vrate[MAXV], vinv[MAXV];     /* cards per roll; 1/bank ratio from the harbor */
  const struct Tables *t;         /* opening values, built when the board is played */
} Board;
typedef struct Tables { float single[2][MAXV], pair[2][MAXV][MAXV]; } Tables;

static const int CDX[6] = {0, 1, 1, 0, -1, -1}, CDY[6] = {-2, -1, 1, 2, 1, -1}; /* N NE SE S SW NW */

static int find_vertex(Board *b, int x, int y, int add) {
  for (int i = 0; i < b->nv; i++) if (b->vx[i] == x && b->vy[i] == y) return i;
  if (!add) return -1;
  if (b->nv >= MAXV) die("too many corners");
  b->vx[b->nv] = (int8_t)x; b->vy[b->nv] = (int8_t)y; b->vharb[b->nv] = -1;
  return b->nv++;
}
static int find_edge(Board *b, int u, int v) {
  for (int i = 0; i < b->vdeg[u]; i++) if (b->vv[u][i] == v) return b->ve[u][i];
  return -1;
}

static char *next_tok(char **s) { char *t; do t = strsep(s, " \t\r\n,"); while (t && !*t); return t; }
static int next_int(char **s, const char *id) {
  char *t = next_tok(s), *end; if (!t) { fprintf(stderr, "board %s: line too short\n", id); exit(1); }
  long v = strtol(t, &end, 10); if (*end) { fprintf(stderr, "board %s: '%s' is not a number\n", id, t); exit(1); }
  return (int)v;
}

static int parse_board(char *line, Board *b, int *odd) {
  memset(b, 0, sizeof *b);
  char *s = line, *t = next_tok(&s);
  if (!t || *t == '#') return 0;
  snprintf(b->id, sizeof b->id, "%s", t);
  t = next_tok(&s);
  if (!t || (strcmp(t, "base") && strcmp(t, "big"))) { fprintf(stderr, "board %s: mode must be base or big\n", b->id); exit(1); }
  b->big = !strcmp(t, "big");
  int nh = next_int(&s, b->id), cres[6] = {0}, cnum[13] = {0};
  if (nh < 1 || nh > MAXH) die("bad tile count");
  b->rob0 = -1;
  for (int i = 0; i < nh; i++) {
    int q = next_int(&s, b->id), r = next_int(&s, b->id), res = next_int(&s, b->id), num = next_int(&s, b->id);
    if (res < 0 || res > 5 || num < 0 || num > 12 || num == 1 || num == 7 || (res == 5) != (num == 0)) {
      fprintf(stderr, "board %s: bad tile (%d,%d) res %d num %d\n", b->id, q, r, res, num); exit(1); }
    for (int j = 0; j < i; j++) if (b->hq[j] == q && b->hr[j] == r) die("two tiles on one spot");
    b->hq[i] = (int8_t)q; b->hr[i] = (int8_t)r; b->hres[i] = (uint8_t)res; b->hnum[i] = (uint8_t)num;
    b->hpip[i] = (uint8_t)(num ? 6 - abs(7 - num) : 0);
    if (res == 5) b->rob0 = i; else b->nhx[num][b->nn[num]++] = (uint8_t)i;
    cres[res]++; cnum[num]++;
    for (int c = 0; c < 6; c++) {
      int v = find_vertex(b, 2 * q + r + CDX[c], 3 * r + CDY[c], 1);
      b->hv[i][c] = (uint8_t)v; b->vh[v][b->vnh[v]++] = (uint8_t)i;
    }
    for (int c = 0; c < 6; c++) {
      int u = b->hv[i][c], v = b->hv[i][(c + 1) % 6], e = find_edge(b, u, v);
      if (e < 0) {
        if (b->ne >= MAXE) die("too many edges");
        e = b->ne++; b->ev[e][0] = (uint8_t)u; b->ev[e][1] = (uint8_t)v;
        b->vv[u][b->vdeg[u]] = (uint8_t)v; b->ve[u][b->vdeg[u]++] = (uint8_t)e;
        b->vv[v][b->vdeg[v]] = (uint8_t)u; b->ve[v][b->vdeg[v]++] = (uint8_t)e;
      }
      b->enh[e]++;
    }
  }
  b->nh = nh;
  int nharb = next_int(&s, b->id);
  for (int i = 0; i < nharb; i++) {
    int q = next_int(&s, b->id), r = next_int(&s, b->id), side = next_int(&s, b->id), type = next_int(&s, b->id);
    int h = -1; for (int j = 0; j < nh; j++) if (b->hq[j] == q && b->hr[j] == r) h = j;
    if (h < 0 || side < 0 || side > 5 || type < 0 || type > 5) { fprintf(stderr, "board %s: bad harbor %d %d %d %d\n", b->id, q, r, side, type); exit(1); }
    int u = b->hv[h][(side + 1) % 6], v = b->hv[h][(side + 2) % 6];
    if (b->enh[find_edge(b, u, v)] != 1) { fprintf(stderr, "board %s: harbor %d %d %d is not on the coast\n", b->id, q, r, side); exit(1); }
    if (b->vharb[u] >= 0 || b->vharb[v] >= 0) { fprintf(stderr, "board %s: two harbors share a corner\n", b->id); exit(1); }
    b->vharb[u] = b->vharb[v] = (int8_t)type;
  }
  if (next_tok(&s)) { fprintf(stderr, "board %s: extra text at the end of the line\n", b->id); exit(1); }
  /* warn (do not refuse) when the box contents are not the official ones */
  static const int RB[6] = {4, 3, 4, 4, 3, 1}, RG[6] = {6, 5, 6, 6, 5, 2};
  static const int NB[13] = {1, 0, 1, 2, 2, 2, 2, 0, 2, 2, 2, 2, 1}, NG[13] = {2, 0, 2, 3, 3, 3, 3, 0, 3, 3, 3, 3, 2};
  for (int i = 0; i < 6; i++) if (cres[i] != (b->big ? RG : RB)[i]) *odd |= 1;
  for (int i = 0; i < 13; i++) if (cnum[i] != (b->big ? NG : NB)[i]) *odd |= 2;
  if (b->nv != (b->big ? 80 : 54) || b->ne != (b->big ? 109 : 72)) *odd |= 4;
  for (int v = 0; v < b->nv; v++) {
    for (int k = 0; k < b->vnh[v]; k++) {
      int h = b->vh[v][k]; if (b->hres[h] == DESERT) continue;
      b->vpip[v][b->hres[h]] = (uint8_t)(b->vpip[v][b->hres[h]] + b->hpip[h]);
      b->vres[v] |= (uint8_t)(1 << b->hres[h]); b->vnum[v] |= (uint16_t)(1 << b->hnum[h]);
    }
    for (int r = 0; r < 5; r++) {
      b->vrate[v][r] = b->vpip[v][r] / 36.f;
      b->vinv[v][r] = b->vharb[v] == 5 ? 1.f / 3 : b->vharb[v] == r ? 0.5f : 0.25f;
    }
  }
  return 1;
}

/* opening value of settlement u, or of the pair u+w, in pip units */
static float open_value(const Board *b, const Params *q, const float *W, int u, int w) {
  float pr[5]; int rm = b->vres[u], nm = b->vnum[u]; float x = 0;
  for (int r = 0; r < 5; r++) pr[r] = b->vpip[u][r];
  if (w >= 0) { rm |= b->vres[w]; nm |= b->vnum[w]; for (int r = 0; r < 5; r++) pr[r] += b->vpip[w][r]; }
  if (q->simple > 0) { for (int r = 0; r < 5; r++) x += pr[r]; return x; }
  for (int r = 0; r < 5; r++) x += W[r] * pr[r];
  x += q->div[__builtin_popcount((unsigned)rm)] + q->num * (float)__builtin_popcount((unsigned)nm);
  x += q->scity * fminf(pr[WHEAT], pr[ORE]) + q->sroad * fminf(pr[WOOD], pr[BRICK]);
  int hu = b->vharb[u], hw = w >= 0 ? b->vharb[w] : -1;
  if (hu == 5 || hw == 5) x += q->h3;
  if (hu >= 0 && hu < 5) x += q->h2b + q->h2 * pr[hu];
  if (hw >= 0 && hw < 5 && hw != hu) x += q->h2b + q->h2 * pr[hw];
  if (w >= 0) for (int i = 0; i < b->vnh[w]; i++) if (b->hres[b->vh[w][i]] < 5) x += q->start; /* w is placed second */
  return x;
}

static void board_tables(const Board *b, const Params *q, int k, Tables *t) {
  float bp[5] = {0}, tot = 0, W[5];
  for (int h = 0; h < b->nh; h++) if (b->hres[h] < 5) { bp[b->hres[h]] += b->hpip[h]; tot += b->hpip[h]; }
  for (int r = 0; r < 5; r++) W[r] = q->w[r] * powf(tot / 5 / fmaxf(bp[r], 1.f), q->alpha);
  for (int u = 0; u < b->nv; u++) {
    t->single[k][u] = open_value(b, q, W, u, -1);
    for (int w = 0; w < b->nv; w++) t->pair[k][u][w] = u == w ? -1e6f : open_value(b, q, W, u, w);
    for (int i = 0; i < b->vdeg[u]; i++) t->pair[k][u][b->vv[u][i]] = -1e6f;
  }
}

/* ----------------------------------------------------------- game state */
typedef struct {
  int h[8];                 /* cards in hand */
  int goal[8];              /* cost of the plan it is saving for */
  int ratio[8];             /* bank trade ratio per resource */
  int inc[8], blk[8];       /* income pips, and the part under the robber */
  v8 rate, brate, inv;      /* the same per roll; value of a surplus card */
  int n;                    /* hand size */
  int vp;                   /* visible points */
  int kn, dev[5], dnew[5];  /* knights played; cards in hand; bought this turn */
  int ns, nc, nr;           /* pieces left */
  int nset, ncity, nroad, nnet, lr, var;
  uint8_t set[8], city[8], road[16], net[40], far[40];
  const Params *q;
  /* cached plans; valid while cver == game ver */
  uint32_t cver, iver, sver;
  float S;                  /* building speed, points per roll */
  int sv[4], se[4]; float sS[4], sP[4]; /* best spot by roads needed: corner, first road, speed gain, odds */
  int cv; float cS;         /* best city */
  int lk, le;               /* longest road: roads missing, next road */
  float dS[MAXV]; uint32_t dSv[MAXV];
} Player;

typedef struct {
  const Board *b;
  int np, robber, laOwner, laCnt, lrOwner, ndeck, devPlayed, cards0, turnNo;
  int bank[8], deck[5], played[5];
  uint32_t ver;
  Rng rng;
  int8_t vown[MAXV], vtyp[MAXV], eown[MAXE], eidx[MAXE];
  uint8_t vfree[MAXV], touch[MAXV];
  uint8_t hc[MAXH][8];      /* building weight per hex and player */
  long prod[5];
  Player p[MAXP];
} Game;

/* plan types: 0-3 settlement after 0-3 roads, 4 city, 5 dev card, 6-8 longest road in 1-3 */
static const int COST[9][8] = {
  {1, 1, 1, 1, 0}, {2, 2, 1, 1, 0}, {3, 3, 1, 1, 0}, {4, 4, 1, 1, 0},
  {0, 0, 0, 2, 3}, {0, 0, 1, 1, 1}, {1, 1, 0, 0, 0}, {2, 2, 0, 0, 0}, {3, 3, 0, 0, 0}};
static const int C_ROAD[8] = {1, 1, 0, 0, 0}, C_SET[8] = {1, 1, 1, 1, 0}, C_CITY[8] = {0, 0, 0, 2, 3}, C_DEV[8] = {0, 0, 1, 1, 1};

static uint8_t DV[5][256]; /* DV[ratio][n] = n / ratio */

static inline float hsum5(v8 a) { return a[0] + a[1] + a[2] + a[3] + a[4]; }
static inline v8 blend(v8i m, v8 a, v8 b) { return (v8)(((v8i)a & m) | ((v8i)b & ~m)); }
static inline v8 vmax(v8 a, v8 b) { return blend(a > b, a, b); }

/* Expected rolls until `need` cards are in hand when surplus converts at rate `inv`.
 * f(T) = sum of (deficits) + inv * (surpluses) is concave and increasing, so Newton
 * from T = 0 climbs to the root without overshooting. */
static inline float eta(v8 need, v8 rate, v8 inv) {
  const v8 one = {1, 1, 1, 1, 1, 1, 1, 1};
  float T = 0;
  for (int it = 0; it < 8; it++) {
    v8 y = rate * T - need, w = blend(y < 0, one, inv);
    float f = hsum5(y * w);
    if (f > -1e-3f) break;
    T -= f / (hsum5(rate * w) + 1e-4f);
    if (T > 500.f) return 500.f;
  }
  return T;
}

static inline v8 basket(const Params *q) { return (v8){q->bk[0], q->bk[1], q->bk[2], q->bk[3], q->bk[4], 0, 0, 0}; }
static inline float speed(const Params *q, v8 rate, v8 inv) { return q->bkvp / (eta(basket(q), rate, inv) + 5.f); }

/* ---------------------------------------------------------- log helpers */
#define LOG(...) do { if (unlikely(g_log != NULL)) fprintf(g_log, __VA_ARGS__); } while (0)
#define VX(v) g->b->vx[v], g->b->vy[v]
#define EX(e) g->b->vx[g->b->ev[e][0]], g->b->vy[g->b->ev[e][0]], g->b->vx[g->b->ev[e][1]], g->b->vy[g->b->ev[e][1]]

/* ---------------------------------------------------------- state changes */
static inline void pay(Game *g, Player *P, const int *c) {
  for (int r = 0; r < 5; r++) { P->h[r] -= c[r]; g->bank[r] += c[r]; P->n -= c[r]; }
  if (g_check) for (int r = 0; r < 5; r++) MUST(P->h[r] >= 0, "paid with cards it does not have");
}
static inline int hidden(const Player *P) { return P->dev[VPCARD] + P->dnew[VPCARD]; }
static inline int total(const Player *P) { return P->vp + hidden(P); }

static inline void sync_rates(Player *P) {
  for (int r = 0; r < 5; r++) { P->rate[r] = (float)P->inc[r] * (1 / 36.f); P->brate[r] = (float)P->blk[r] * (1 / 36.f); }
}

/* longest trail from v over own roads; a rival's building stops it */
static int trail(const Game *g, int me, int v, unsigned used) {
  const Board *b = g->b; int best = 0;
  for (int i = 0; i < b->vdeg[v]; i++) {
    int e = b->ve[v][i]; if (g->eown[e] != me) continue;
    unsigned m = 1u << g->eidx[e]; if (used & m) continue;
    int u = b->vv[v][i], l = 1;
    if (g->vown[u] < 0 || g->vown[u] == me) l += trail(g, me, u, used | m);
    if (l > best) best = l;
  }
  return best;
}
static void longest(Game *g, int me) {
  Player *P = &g->p[me]; int L = 0;
  for (int i = 0; i < P->nnet; i++) { int t = trail(g, me, P->net[i], 0); P->far[i] = (uint8_t)t; if (t > L) L = t; }
  P->lr = L;
}
static void update_lr(Game *g) {
  int mx = 0, cnt = 0, who = -1, own = g->lrOwner;
  for (int p = 0; p < g->np; p++) { int l = g->p[p].lr; if (l > mx) { mx = l; cnt = 1; who = p; } else if (l == mx) cnt++; }
  int nw;
  if (mx < 5) nw = -1; else if (own >= 0 && g->p[own].lr == mx) nw = own; else nw = cnt == 1 ? who : -1;
  if (nw != own) { if (own >= 0) g->p[own].vp -= 2; if (nw >= 0) g->p[nw].vp += 2; g->lrOwner = nw; LOG("L %d\n", nw); }
}

static void add_income(Game *g, int me, int v) {
  const Board *b = g->b; Player *P = &g->p[me];
  for (int i = 0; i < b->vnh[v]; i++) {
    int h = b->vh[v][i]; g->hc[h][me]++;
    if (b->hres[h] < 5) { P->inc[b->hres[h]] += b->hpip[h]; if (h == g->robber) P->blk[b->hres[h]] += b->hpip[h]; }
  }
  sync_rates(P); P->iver++;
}

static void touch_vertex(Game *g, int me, int v) {
  if (g->touch[v] & (1 << me)) return;
  g->touch[v] |= (uint8_t)(1 << me); Player *P = &g->p[me]; P->net[P->nnet++] = (uint8_t)v;
}

static void build_road(Game *g, int me, int e) {
  Player *P = &g->p[me]; const Board *b = g->b; int u = b->ev[e][0], v = b->ev[e][1];
  if (g_check) {
    MUST(g->eown[e] < 0, "road on a taken edge"); MUST(P->nr > 0, "no road pieces left");
    int ok = 0;
    for (int k = 0; k < 2; k++) {
      int a = k ? v : u; if (g->vown[a] == me) ok = 1;
      if (g->vown[a] < 0) for (int i = 0; i < b->vdeg[a]; i++) if (g->eown[b->ve[a][i]] == me) ok = 1;
    }
    MUST(ok, "road is not connected");
  }
  g->eown[e] = (int8_t)me; g->eidx[e] = (int8_t)P->nroad; P->road[P->nroad++] = (uint8_t)e; P->nr--;
  touch_vertex(g, me, u); touch_vertex(g, me, v);
  LOG("R %d %d %d %d %d\n", me, EX(e));
  longest(g, me); update_lr(g); g->ver++;
}

static void build_settlement(Game *g, int me, int v, int setup) {
  Player *P = &g->p[me]; const Board *b = g->b;
  if (g_check) {
    MUST(g->vown[v] < 0, "corner is taken"); MUST(P->ns > 0, "no settlement pieces left");
    for (int i = 0; i < b->vdeg[v]; i++) MUST(g->vown[b->vv[v][i]] < 0, "distance rule broken");
    if (!setup) { int ok = 0; for (int i = 0; i < b->vdeg[v]; i++) ok |= g->eown[b->ve[v][i]] == me; MUST(ok, "settlement without a road"); }
  }
  g->vown[v] = (int8_t)me; g->vtyp[v] = 1; g->vfree[v] = 0;
  for (int i = 0; i < b->vdeg[v]; i++) g->vfree[b->vv[v][i]] = 0;
  P->set[P->nset++] = (uint8_t)v; P->ns--; P->vp++;
  int hb = b->vharb[v];
  if (hb >= 0) {
    for (int r = 0; r < 5; r++) { int t = hb == 5 ? 3 : hb == r ? 2 : 4; if (t < P->ratio[r]) P->ratio[r] = t; }
    P->inv = vmax(P->inv, b->vinv[v]);
  }
  LOG("S %d %d %d\n", me, VX(v));
  add_income(g, me, v); g->ver++;
  if (!setup) { /* may cut a rival's road */
    int cut = 0;
    for (int p = 0; p < g->np; p++) if (p != me && (g->touch[v] & (1 << p))) {
      int c = 0; for (int i = 0; i < b->vdeg[v]; i++) c += g->eown[b->ve[v][i]] == p;
      if (c >= 1) { longest(g, p); cut = 1; }
    }
    if (cut) update_lr(g);
  }
}

static void build_city(Game *g, int me, int v) {
  Player *P = &g->p[me];
  if (g_check) { MUST(g->vown[v] == me && g->vtyp[v] == 1, "city needs an own settlement"); MUST(P->nc > 0, "no city pieces left"); }
  g->vtyp[v] = 2; P->nc--; P->ns++; P->vp++;
  for (int i = 0; i < P->nset; i++) if (P->set[i] == v) { P->set[i] = P->set[--P->nset]; break; }
  P->city[P->ncity++] = (uint8_t)v;
  LOG("C %d %d %d\n", me, VX(v));
  add_income(g, me, v); g->ver++;
}

static void buy_dev(Game *g, int me) {
  Player *P = &g->p[me]; int x = (int)rndn(&g->rng, (uint32_t)g->ndeck), t = 0;
  while (x >= g->deck[t]) x -= g->deck[t++];
  g->deck[t]--; g->ndeck--; P->dnew[t]++;
  LOG("V %d %d\n", me, t);
}

/* ----------------------------------------------------------- robber */
static void move_robber(Game *g, int me) {
  const Board *b = g->b; const Params *q = g->p[me].q; float w[8] = {0}; int mx = 0;
  for (int p = 0; p < g->np; p++) if (p != me && g->p[p].vp > mx) mx = g->p[p].vp;
  for (int p = 0; p < g->np; p++) w[p] = p == me ? -q->own : expf(q->threat * (float)(g->p[p].vp - mx)) * (g->p[p].n > 0 ? 1.f : 0.9f);
  int best = -1; float bs = -1e9f;
  for (int h = 0; h < b->nh; h++) {
    if (h == g->robber) continue;
    float s = 0; for (int p = 0; p < g->np; p++) s += (float)g->hc[h][p] * w[p];
    s = s * (float)b->hpip[h] + 0.3f * rndf(&g->rng); /* small noise breaks ties at random */
    if (s > bs) { bs = s; best = h; }
  }
  int old = g->robber;
  for (int k = 0; k < 2; k++) {
    int h = k ? best : old; if (h < 0 || b->hres[h] == DESERT) continue;
    for (int p = 0; p < g->np; p++) if (g->hc[h][p]) {
      Player *Q = &g->p[p]; Q->blk[b->hres[h]] += (k ? 1 : -1) * g->hc[h][p] * b->hpip[h]; sync_rates(Q);
    }
  }
  if (g_check) MUST(best != old, "robber must move");
  g->robber = best; LOG("B %d %d %d\n", me, b->hq[best], b->hr[best]);
  int vic = -1; bs = -1e9f;
  for (int p = 0; p < g->np; p++) if (p != me && g->hc[best][p] && g->p[p].n > 0) {
    float s = w[p] + 0.02f * rndf(&g->rng); if (s > bs) { bs = s; vic = p; } }
  if (vic >= 0) {
    Player *Q = &g->p[vic], *P = &g->p[me]; int x = (int)rndn(&g->rng, (uint32_t)Q->n), r = 0;
    while (x >= Q->h[r]) x -= Q->h[r++];
    Q->h[r]--; Q->n--; P->h[r]++; P->n++; LOG("T %d %d %d\n", me, vic, r);
  }
}

static void play_knight(Game *g, int me) {
  Player *P = &g->p[me]; P->dev[KNIGHT]--; g->played[KNIGHT]++; P->kn++; g->devPlayed = 1; LOG("K %d\n", me);
  if (g_check) MUST(P->dev[KNIGHT] >= 0, "played a knight it does not have");
  if (P->kn >= 3 && P->kn > g->laCnt) {
    if (g->laOwner != me) { if (g->laOwner >= 0) g->p[g->laOwner].vp -= 2; P->vp += 2; g->laOwner = me; LOG("A %d\n", me); }
    g->laCnt = P->kn;
  }
  move_robber(g, me);
}

static void discard_half(Game *g, int me) {
  Player *P = &g->p[me]; int d = P->n / 2;
  while (d-- > 0) { /* drop what the plan needs least, then what comes back fastest */
    int best = 0; float bs = -1e9f;
    for (int r = 0; r < 5; r++) if (P->h[r] > 0) {
      int sur = P->h[r] - P->goal[r];
      float s = (sur > 0 ? 10.f + (float)sur : 0.f) + 4.f * P->rate[r]; if (s > bs) { bs = s; best = r; } }
    P->h[best]--; P->n--; g->bank[best]++; LOG("X %d %d\n", me, best);
  }
}

static void produce(Game *g, int num) {
  const Board *b = g->b; int gain[MAXP][5] = {{0}}, tot[5] = {0}, any = 0;
  for (int k = 0; k < b->nn[num]; k++) {
    int h = b->nhx[num][k]; if (h == g->robber) continue;
    int r = b->hres[h];
    for (int p = 0; p < g->np; p++) { int c = g->hc[h][p]; gain[p][r] += c; tot[r] += c; any |= c; }
  }
  if (!any) return;
  for (int r = 0; r < 5; r++) if (tot[r]) {
    if (unlikely(tot[r] > g->bank[r])) { /* bank short: nobody gets any, unless only one player is owed */
      int cnt = 0, who = 0; for (int p = 0; p < g->np; p++) if (gain[p][r]) { cnt++; who = p; }
      for (int p = 0; p < g->np; p++) gain[p][r] = 0;
      if (cnt == 1) gain[who][r] = g->bank[r];
      tot[r] = gain[who][r];
    }
    g->bank[r] -= tot[r]; g->prod[r] += tot[r];
    for (int p = 0; p < g->np; p++) if (gain[p][r]) { g->p[p].h[r] += gain[p][r]; g->p[p].n += gain[p][r]; LOG("P %d %d %d\n", p, r, gain[p][r]); }
  }
}

/* --------------------------------------------------------------- plans */
static inline float speed_gain(Game *g, Player *P, int v) {
  if (P->dSv[v] != P->iver) {
    P->dSv[v] = P->iver;
    P->dS[v] = speed(P->q, P->rate + g->b->vrate[v], vmax(P->inv, g->b->vinv[v])) - P->S;
  }
  return P->dS[v];
}
static inline float horizon(const Game *g, const Params *q) {
  int mx = 0; for (int p = 0; p < g->np; p++) if (g->p[p].vp > mx) mx = g->p[p].vp;
  float h = q->hz * (float)(10 - mx) / 8.f; return h > 4.f ? h : 4.f;
}

static void refresh(Game *g, int me) {
  Player *P = &g->p[me]; if (P->cver == g->ver) return;
  P->cver = g->ver; const Board *b = g->b; const Params *q = P->q;
  if (P->sver != P->iver) { P->sver = P->iver; P->S = speed(q, P->rate, P->inv); }
  float H = horizon(g, q), pdk[4] = {1.f, q->pd, q->pd * q->pd, q->pd * q->pd * q->pd};
  /* spots reachable with 0-3 more roads */
  uint8_t dist[MAXV]; memset(dist, 255, (size_t)b->nv);
  uint8_t que[MAXV], first[MAXV]; int qn = 0, qh = 0; float sb[4];
  for (int d = 0; d < 4; d++) { P->sv[d] = -1; sb[d] = -1e9f; }
  for (int i = 0; i < P->nnet; i++) { int v = P->net[i]; dist[v] = 0; que[qn++] = (uint8_t)v; }
  unsigned others = ~(1u << me);
  while (qh < qn) {
    int v = que[qh++], d = dist[v];
    if (g->vfree[v]) {
      unsigned near = 0; for (int i = 0; i < b->vdeg[v]; i++) near |= g->touch[b->vv[v][i]];
      float pg = (g->touch[v] & others) ? (d ? q->c0 : q->c00) : (near & others) ? (d ? q->c1 : q->c01) : 1.f;
      pg *= pdk[d];
      float s = speed_gain(g, P, v), x = pg * (1.f + H * s);
      if (x > sb[d]) { sb[d] = x; P->sv[d] = v; P->se[d] = d ? first[v] : -1; P->sS[d] = s; P->sP[d] = pg; }
    }
    if (d == 3 || (g->vown[v] >= 0 && g->vown[v] != me)) continue;
    for (int i = 0; i < b->vdeg[v]; i++) {
      int e = b->ve[v][i], u = b->vv[v][i];
      if (g->eown[e] >= 0 || dist[u] != 255) continue;
      dist[u] = (uint8_t)(d + 1); first[u] = d ? first[v] : (uint8_t)e; que[qn++] = (uint8_t)u;
    }
  }
  /* best city */
  P->cv = -1; float cb = -1e9f;
  for (int i = 0; i < P->nset; i++) {
    int v = P->set[i]; float s = speed(q, P->rate + b->vrate[v], P->inv) - P->S;
    if (s > cb) { cb = s; P->cv = v; }
  }
  P->cS = cb;
  /* longest road */
  P->lk = 0; P->le = -1;
  if (g->lrOwner != me) {
    int target = g->lrOwner >= 0 ? g->p[g->lrOwner].lr + 1 : 5; if (target < 5) target = 5;
    if (target - P->lr <= 3 && P->nr > 0) {
      float bx = 1e9f;
      for (int i = 0; i < P->nnet; i++) {
        int a = P->net[i]; if (g->vown[a] >= 0 && g->vown[a] != me) continue;
        for (int j = 0; j < b->vdeg[a]; j++) {
          int e = b->ve[a][j], u = b->vv[a][j]; if (g->eown[e] >= 0) continue;
          int L = P->far[i] + 1, open = 0, rival = g->vown[u] >= 0 && g->vown[u] != me;
          if (!rival) {
            if (g->touch[u] & (1 << me)) { /* may join two separate roads: check the real length */
              for (int k = 0; k < P->nnet; k++) if (P->net[k] == u) { int s = P->far[k] + 1; if (s > L) L = s; }
              g->eown[e] = (int8_t)me; g->eidx[e] = (int8_t)P->nroad;
              for (int k = 0; k < P->nnet; k++) { int s = trail(g, me, P->net[k], 0); if (s > L) L = s; }
              g->eown[e] = -1;
            }
            for (int k = 0; k < b->vdeg[u]; k++) if (b->ve[u][k] != e && g->eown[b->ve[u][k]] < 0) open++;
          }
          if (L <= P->lr) continue;
          int k = 1 + (target > L ? target - L : 0); if (k > 3 || k > P->nr || (k > 1 && !open)) continue;
          float x = (float)k - 0.1f * (float)open; if (x < bx) { bx = x; P->lk = k; P->le = e; }
        }
      }
    }
  }
}

typedef struct { int t, v, e; float V, T, sc; } Goal;

/* list the plans open to a player with worth V (points) and waiting time T (rolls) */
static int plans(Game *g, int me, Goal *G) {
  Player *P = &g->p[me]; const Params *q = P->q; refresh(g, me);
  float H = horizon(g, q); int n = 0, left = 10 - total(P);
  for (int d = 0; d < 4; d++) if (P->sv[d] >= 0 && P->ns > 0 && P->nr >= d) {
    float V = P->sP[d] * (1.f + H * P->sS[d]); if (left <= 1) V += q->winb * P->sP[d];
    G[n++] = (Goal){d, P->sv[d], P->se[d], V, 0, 0};
  }
  if (P->nc > 0 && P->cv >= 0) G[n++] = (Goal){4, P->cv, -1, 1.f + H * P->cS + (left <= 1 ? q->winb : 0.f), 0, 0};
  if (g->ndeck > 0) {
    float rem[5], tot = 0; static const int D0[2][5] = {{14, 5, 2, 2, 2}, {20, 5, 3, 3, 3}};
    for (int t = 0; t < 5; t++) { rem[t] = (float)(D0[g->b->big][t] - g->played[t] - P->dev[t] - P->dnew[t]); tot += rem[t]; }
    int K = P->kn + P->dev[KNIGHT] + P->dnew[KNIGHT], need = g->laOwner == me ? 9 : (g->laCnt >= 3 ? g->laCnt + 1 : 3) - K;
    float army = need <= 0 ? 0.1f : need == 1 ? q->army1 : need == 2 ? q->army2 : need == 3 ? q->army3 : need == 4 ? q->army4 : 0.1f;
    float V = (rem[KNIGHT] * (army + q->dkn) + rem[VPCARD] * q->dvp + rem[ROADB] * q->drb + rem[PLENTY] * q->dyop + rem[MONO] * q->dmono) / tot;
    if (left <= 1) V += q->winb * rem[VPCARD] / tot;
    if (left <= 2 && need == 1) V += q->winb * rem[KNIGHT] / tot * 0.7f;
    G[n++] = (Goal){5, -1, -1, V, 0, 0};
  }
  if (P->lk > 0) {
    int mx = 0; for (int p = 0; p < g->np; p++) if (g->p[p].vp > mx) mx = g->p[p].vp;
    float V = (2.f + (g->lrOwner >= 0 ? 0.5f : 0.f)) * q->lrv * fmaxf(0.f, 1.f - q->lrp * (float)(10 - mx) / 8.f);
    for (int k = 1; k < P->lk; k++) V *= q->lrk;
    if (left <= 2) V += q->winb * 0.8f;
    G[n++] = (Goal){5 + P->lk, -1, P->le, V, 0, 0};
  }
  v8 rate = P->rate - (1.f - q->blk) * P->brate, inv = vmax(P->inv, (v8){q->ptq, q->ptq, q->ptq, q->ptq, q->ptq, 0, 0, 0});
  for (int i = 0; i < n; i++) {
    const int *c = COST[G[i].t]; int D = 0, conv = 0; v8 need = {0};
    for (int r = 0; r < 5; r++) { int x = c[r] - P->h[r]; need[r] = (float)x; if (x > 0) D += x; else conv += DV[P->ratio[r]][-x]; }
    if (D == 0) G[i].T = 0;
    else if (conv >= D) { G[i].T = 0; G[i].V -= q->tl * 3.f * (float)D; }
    else { float T = eta(need, rate, inv); G[i].T = (T > 1.f ? T : 1.f) + 0.5f * (float)g->np; }
    G[i].sc = G[i].V / (G[i].T + q->t0);
  }
  return n;
}
static int best_plan(const Goal *G, int n) { int b = 0; for (int i = 1; i < n; i++) if (G[i].sc > G[b].sc) b = i; return b; }

static inline int can_pay(const Player *P, const int *c) { for (int r = 0; r < 5; r++) if (P->h[r] < c[r]) return 0; return 1; }
static inline const int *step_cost(int t) { return t == 0 ? C_SET : t == 4 ? C_CITY : t == 5 ? C_DEV : C_ROAD; }

static void do_step(Game *g, int me, const Goal *G) {
  Player *P = &g->p[me]; pay(g, P, step_cost(G->t));
  if (G->t == 0) build_settlement(g, me, G->v, 0);
  else if (G->t == 4) build_city(g, me, G->v);
  else if (G->t == 5) buy_dev(g, me);
  else build_road(g, me, G->e);
}

static void bank_trade(Game *g, int me, int give, int get) {
  Player *P = &g->p[me]; int k = P->ratio[give];
  if (g_check) MUST(P->h[give] >= k && g->bank[get] > 0 && give != get, "bad bank trade");
  P->h[give] -= k; g->bank[give] += k; P->h[get]++; g->bank[get]--; P->n -= k - 1; LOG("N %d %d %d %d\n", me, give, k, get);
}

/* finish the plan right now with bank trades, if surplus cards allow it */
static int bank_complete(Game *g, int me, const int *c) {
  Player *P = &g->p[me]; int D = 0, conv = 0, sur[5];
  for (int r = 0; r < 5; r++) { sur[r] = P->h[r] - c[r]; if (sur[r] < 0) { D -= sur[r]; if (g->bank[r] < -sur[r]) return 0; } else conv += DV[P->ratio[r]][sur[r]]; }
  if (D == 0 || conv < D) return 0;
  for (int r = 0; r < 5; r++) while (sur[r] < 0) {
    int b = -1; float bs = 0; for (int s = 0; s < 5; s++) if (sur[s] >= P->ratio[s]) { float x = (float)sur[s] / (float)P->ratio[s]; if (x > bs) { bs = x; b = s; } }
    bank_trade(g, me, b, r); sur[b] -= P->ratio[b]; sur[r]++;
  }
  return 1;
}

/* 1:1 swap: each side gets a card its plan lacks and gives one its plan does not need */
static int player_trade(Game *g, int me) {
  Player *P = &g->p[me]; int lim = (int)P->q->tradevp; if (P->vp >= lim) return 0;
  int def[5], nd = 0; for (int r = 0; r < 5; r++) if (P->goal[r] > P->h[r]) def[nd++] = r;
  for (int i = 1; i < nd; i++) for (int j = i; j > 0 && P->rate[def[j]] < P->rate[def[j - 1]]; j--) { int t = def[j]; def[j] = def[j - 1]; def[j - 1] = t; }
  for (int i = 0; i < nd; i++) {
    int m = def[i], bq = -1, bg = -1; float bs = -1e9f;
    for (int p = 0; p < g->np; p++) {
      Player *Q = &g->p[p]; if (p == me || Q->vp >= lim || Q->h[m] <= Q->goal[m]) continue;
      int gv = -1, gs = 0;
      for (int r = 0; r < 5; r++) if (r != m && Q->goal[r] > Q->h[r] && P->h[r] - P->goal[r] > gs) { gs = P->h[r] - P->goal[r]; gv = r; }
      if (gv < 0) continue;
      float s = -(float)Q->vp + 0.9f * rndf(&g->rng); if (s > bs) { bs = s; bq = p; bg = gv; }
    }
    if (bq >= 0) {
      Player *Q = &g->p[bq]; P->h[bg]--; Q->h[bg]++; Q->h[m]--; P->h[m]++; LOG("W %d %d %d %d\n", me, bq, bg, m); return 1; }
  }
  return 0;
}

static void free_roads(Game *g, int me) { /* road building card */
  for (int k = 2; k > 0; k--) {
    Player *P = &g->p[me]; if (P->nr == 0) return;
    refresh(g, me); int e = -1; float bs = 0, H = horizon(g, P->q);
    if (P->lk > 0) { e = P->le; bs = P->lk <= k ? 3.f : 1.f / (float)P->lk; }
    if (P->ns > 0) for (int d = 1; d < 4; d++) if (P->sv[d] >= 0) { float x = P->sP[d] * (1.f + H * P->sS[d]) / (float)(d + 1); if (x > bs) { bs = x; e = P->se[d]; } }
    if (e < 0) return;
    build_road(g, me, e);
  }
}

static int use_dev(Game *g, int me, const Goal *G, int n, const Goal *b) {
  Player *P = &g->p[me]; const Params *q = P->q;
  if (P->dev[KNIGHT]) {
    int k = P->kn + 1, army = g->laOwner != me && k >= 3 && k > g->laCnt, hit = g->robber >= 0 && g->hc[g->robber][me] && g->b->hpip[g->robber];
    if (army || hit || P->dev[KNIGHT] >= (int)q->knmin) { play_knight(g, me); return 1; }
  }
  int D = 0, kinds = 0, miss = -1; for (int r = 0; r < 5; r++) { int x = b->t >= 0 ? COST[b->t][r] - P->h[r] : 0; if (x > 0) { D += x; kinds++; miss = r; } }
  if (P->dev[ROADB] && P->nr > 0) {
    int use = 0; for (int i = 0; i < n; i++) use |= (G[i].t >= 1 && G[i].t <= 3) || G[i].t >= 6;
    if (use) { P->dev[ROADB]--; g->played[ROADB]++; g->devPlayed = 1; LOG("F %d\n", me); free_roads(g, me); LOG("f %d\n", me); return 1; }
  }
  if (P->dev[PLENTY] && D >= 1 && D <= 2 && b->V > 0.9f) {
    int got[2], k = 0;
    for (int r = 0; r < 5; r++) for (int x = COST[b->t][r] - P->h[r]; x > 0 && k < 2; x--) got[k++] = r;
    if (k == 1) { int s = -1; float lo = 1e9f; for (int r = 0; r < 5; r++) { float x = P->rate[r] + 0.05f * (float)P->h[r]; if (g->bank[r] > (r == got[0]) && x < lo) { lo = x; s = r; } } if (s < 0) return 0; got[k++] = s; }
    if (g->bank[got[0]] > 0 && g->bank[got[1]] > (got[0] == got[1])) {
      P->dev[PLENTY]--; g->played[PLENTY]++; g->devPlayed = 1; LOG("Y %d %d %d\n", me, got[0], got[1]);
      for (int i = 0; i < 2; i++) { P->h[got[i]]++; g->bank[got[i]]--; P->n++; } return 1; }
  }
  if (P->dev[MONO]) {
    int s[5] = {0}, r = -1; for (int p = 0; p < g->np; p++) if (p != me) for (int x = 0; x < 5; x++) s[x] += g->p[p].h[x];
    if (kinds == 1 && s[miss] >= D && b->V > 0.9f) r = miss;
    else { int m = 0; for (int x = 1; x < 5; x++) if (s[x] > s[m]) m = x; if (s[m] >= (int)q->monomin) r = m; }
    if (r >= 0) {
      P->dev[MONO]--; g->played[MONO]++; g->devPlayed = 1; LOG("M %d %d\n", me, r);
      for (int p = 0; p < g->np; p++) if (p != me) { Player *Q = &g->p[p]; P->h[r] += Q->h[r]; P->n += Q->h[r]; Q->n -= Q->h[r]; Q->h[r] = 0; }
      return 1; }
  }
  return 0;
}

static inline float robber_risk(const Game *g, const Params *q, int n) {
  if (n <= 7) return 0;
  return (g->np == 3 ? 0.42f : g->np == 4 ? 0.52f : g->np == 5 ? 0.60f : 0.67f) * (float)(n / 2) * q->cardv;
}

/* buy something else that is affordable now if it hardly delays the main plan */
static int side_purchase(Game *g, int me, const Goal *G, int n, int bi) {
  Player *P = &g->p[me]; const Params *q = P->q; const int *cb = COST[G[bi].t]; int pick = -1; float bs = q->side;
  v8 rate = P->rate - (1.f - q->blk) * P->brate, inv = vmax(P->inv, (v8){q->ptq, q->ptq, q->ptq, q->ptq, q->ptq, 0, 0, 0});
  float rho = G[bi].sc, r0 = robber_risk(g, q, P->n);
  for (int i = 0; i < n; i++) {
    if (i == bi) continue;
    const int *c = step_cost(G[i].t); if (!can_pay(P, c)) continue;
    int road = c == C_ROAD, cost = road ? 2 : c == C_SET ? 4 : c == C_CITY ? 5 : 3; float V = G[i].V;
    if (road) V *= q->stepv / (float)(G[i].t <= 3 ? G[i].t + 1 : G[i].t - 5);
    v8 need = {0}; int hurts = 0;
    for (int r = 0; r < 5; r++) { int x = cb[r] - P->h[r] + c[r]; need[r] = (float)x; hurts |= c[r] && x > 0; }
    float T = hurts ? eta(need, rate, inv) + 0.5f * (float)g->np : G[bi].T, delay = T > G[bi].T ? T - G[bi].T : 0;
    float x = V + r0 - robber_risk(g, q, P->n - cost) - rho * delay;
    if (x > bs) { bs = x; pick = i; }
  }
  if (pick < 0) return 0;
  do_step(g, me, &G[pick]); return 1;
}

/* over 7 cards and nothing to buy: turn surplus into a missing card */
static int dump_trade(Game *g, int me) {
  Player *P = &g->p[me]; int s = -1, m = -1; float bs = 0, lo = 1e9f;
  for (int r = 0; r < 5; r++) {
    int sur = P->h[r] - P->goal[r];
    if (sur >= P->ratio[r] && (float)sur / (float)P->ratio[r] > bs) { bs = (float)sur / (float)P->ratio[r]; s = r; }
    if (sur < 0 && g->bank[r] > 0 && P->rate[r] < lo) { lo = P->rate[r]; m = r; }
  }
  if (s < 0 || m < 0) return 0;
  bank_trade(g, me, s, m); return 1;
}

static void verify(const Game *g);

/* spend: phase 0 = own turn, 1 = special building phase (5-6 players) */
static void act(Game *g, int me, int phase) {
  Player *P = &g->p[me]; int trades = 0;
  for (int it = 0; it < 24; it++) {
    if (g_check) verify(g);
    if (phase == 0 && total(P) >= 10) return;
    Goal G[9]; int n = plans(g, me, G);
    if (!n) { memset(P->goal, 0, sizeof P->goal); Goal none = {-1, -1, -1, 0, 0, 0}; if (phase == 0 && !g->devPlayed && use_dev(g, me, G, 0, &none)) continue; return; }
    int bi = best_plan(G, n); const Goal *b = &G[bi]; memcpy(P->goal, COST[b->t], sizeof P->goal);
    if (phase == 0 && !g->devPlayed && use_dev(g, me, G, n, b)) continue;
    if (can_pay(P, step_cost(b->t))) { do_step(g, me, b); continue; }
    if (phase == 0) {
      if (trades < (int)P->q->trades && player_trade(g, me)) { trades++; continue; }
      if (bank_complete(g, me, COST[b->t])) continue;
    }
    if (side_purchase(g, me, G, n, bi)) continue;
    if (phase == 0 && P->n > 7 && dump_trade(g, me)) continue;
    return;
  }
}

/* -------------------------------------------------------------- opening */
static int pick_soft(Game *g, const float *val, const uint8_t *ok, int n, float tau) {
  float mx = -1e9f, w[MAXV], tot = 0; int last = -1;
  for (int v = 0; v < n; v++) if (ok[v] && val[v] > mx) mx = val[v];
  float it = 1.f / (tau > 1e-4f ? tau : 1e-4f);
  for (int v = 0; v < n; v++) { w[v] = ok[v] && (val[v] - mx) * it > -9.f ? expf((val[v] - mx) * it) : 0.f; tot += w[v]; }
  float x = rndf(&g->rng) * tot;
  for (int v = 0; v < n; v++) if (w[v] > 0) { last = v; if ((x -= w[v]) < 0) return v; }
  return last;
}

/* best partner for a first settlement at v once the next `m` picks have gone to the
 * strongest single spots: a greedy preview of the rest of the draft */
static float partner_value(const Game *g, int k, int v, int m, const uint8_t *order, int no) {
  const Board *b = g->b; uint8_t fr[MAXV]; memcpy(fr, g->vfree, (size_t)b->nv);
  fr[v] = 0; for (int i = 0; i < b->vdeg[v]; i++) fr[b->vv[v][i]] = 0;
  for (int i = 0; i < no && m > 0; i++) { int u = order[i]; if (!fr[u]) continue; m--; fr[u] = 0; for (int j = 0; j < b->vdeg[u]; j++) fr[b->vv[u][j]] = 0; }
  float best = -1e6f; const float *pr = b->t->pair[k][v];
  for (int w = 0; w < b->nv; w++) { float x = fr[w] ? pr[w] : -1e6f; best = x > best ? x : best; }
  return best;
}

static void draft(Game *g) {
  const Board *b = g->b; int np = g->np, nv = b->nv;
  for (int i = 0; i < 2 * np; i++) {
    int me = i < np ? i : 2 * np - 1 - i; Player *P = &g->p[me]; const Params *q = P->q; int k = P->var; float val[MAXV];
    if (i < np) {
      const float *sg = b->t->single[k]; int m = 2 * (np - 1 - i); float look = i == np - 1 ? 1.f : q->look;
      if (look > 0 && q->simple <= 0) {
        /* free spots by single value, best first */
        uint8_t ord[MAXV]; int no = 0; for (int v = 0; v < nv; v++) if (g->vfree[v]) { int j = no++; while (j > 0 && sg[ord[j - 1]] < sg[v]) { ord[j] = ord[j - 1]; j--; } ord[j] = (uint8_t)v; }
        for (int v = 0; v < nv; v++) val[v] = -1e6f;
        int top = no < 16 ? no : 16; for (int j = 0; j < top; j++) { int v = ord[j]; val[v] = (1.f - look) * sg[v] + look * partner_value(g, k, v, m, ord, no); }
        P->set[7] = 0; uint8_t ok[MAXV]; for (int v = 0; v < nv; v++) ok[v] = val[v] > -1e5f;
        int v = pick_soft(g, val, ok, nv, q->tau1); build_settlement(g, me, v, 1);
      } else { int v = pick_soft(g, sg, g->vfree, nv, q->tau1); build_settlement(g, me, v, 1); }
    } else {
      int v = pick_soft(g, b->t->pair[k][P->set[0]], g->vfree, nv, q->tau2); build_settlement(g, me, v, 1);
      for (int j = 0; j < b->vnh[v]; j++) { int r = b->hres[b->vh[v][j]]; if (r < 5) { P->h[r]++; P->n++; g->bank[r]--; LOG("G %d %d\n", me, r); } }
    }
    /* first road: toward the best open spot two steps away */
    int v = P->set[P->nset - 1]; float rv[3]; uint8_t ok[3]; P->S = speed(q, P->rate, P->inv);
    int rest = 2 * np - 1 - i;
    for (int j = 0; j < b->vdeg[v]; j++) {
      int e = b->ve[v][j], u = b->vv[v][j]; ok[j] = g->eown[e] < 0; float b1 = 0, b2 = 0;
      for (int l = 0; l < b->vdeg[u]; l++) {
        int w = b->vv[u][l]; if (w == v || !g->vfree[w]) continue;
        float x = 1.f + q->hz * speed_gain(g, P, w);
        if (rest) { int better = 0; for (int z = 0; z < nv; z++) better += g->vfree[z] && b->t->single[k][z] > b->t->single[k][w]; if (better < rest) x *= q->surv; }
        if (x > b1) { b2 = b1; b1 = x; } else if (x > b2) b2 = x;
      }
      rv[j] = b1 + 0.25f * b2;
    }
    int j = pick_soft(g, rv, ok, b->vdeg[v], q->taur); build_road(g, me, b->ve[v][j]);
  }
}

/* ----------------------------------------------------------- one game */
typedef struct { int winner, turns, pts[MAXP], v1[MAXP], v2[MAXP]; float open[MAXP]; long prod[5]; } Result;

static void new_game(Game *g, const Board *b, int np, uint64_t seed, const uint8_t *var) {
  memset(g, 0, offsetof(Game, p)); memset(g->p, 0, sizeof(Player) * (size_t)np);
  g->b = b; g->np = np; g->rng.s = seed; g->robber = b->rob0; g->laOwner = g->lrOwner = -1; g->ver = 1;
  static const int D0[2][5] = {{14, 5, 2, 2, 2}, {20, 5, 3, 3, 3}};
  g->cards0 = b->big ? 24 : 19; for (int r = 0; r < 5; r++) { g->bank[r] = g->cards0; g->deck[r] = D0[b->big][r]; }
  g->ndeck = b->big ? 34 : 25;
  memset(g->vown, -1, sizeof g->vown); memset(g->eown, -1, sizeof g->eown); memset(g->vfree, 0, sizeof g->vfree); memset(g->vfree, 1, (size_t)b->nv);
  for (int p = 0; p < np; p++) {
    Player *P = &g->p[p]; P->ns = 5; P->nc = 4; P->nr = 15; P->iver = 1; P->var = var ? var[p] : 0; P->q = &PV[P->var];
    for (int r = 0; r < 5; r++) { P->ratio[r] = 4; P->inv[r] = 0.25f; }
  }
}

/* one turn; returns 1 when `me` wins */
static int turn(Game *g, int me) {
  Player *P = &g->p[me]; g->devPlayed = 0; LOG("U %d\n", me);
  if (total(P) >= 10) return 1;
  if (P->dev[KNIGHT] && g->robber >= 0 && g->hc[g->robber][me] && g->b->hpip[g->robber] * g->hc[g->robber][me] >= 2) { play_knight(g, me); if (total(P) >= 10) return 1; }
  uint32_t x = rndn(&g->rng, 36); int d1 = (int)(x / 6) + 1, d2 = (int)(x % 6) + 1; LOG("D %d %d\n", d1, d2);
  if (d1 + d2 == 7) {
    for (int p = 0; p < g->np; p++) if (g->p[p].n > 7) discard_half(g, p);
    move_robber(g, me);
  } else produce(g, d1 + d2);
  act(g, me, 0);
  if (total(P) >= 10) return 1;
  for (int t = 0; t < 5; t++) { P->dev[t] += P->dnew[t]; P->dnew[t] = 0; }
  if (g->np >= 5) for (int k = 1; k < g->np; k++) { /* 5-6 players: special building phase */
    int p = (me + k) % g->np; Player *Q = &g->p[p]; if (Q->n < 2) continue;
    LOG("Q %d\n", p); act(g, p, 1);
    for (int t = 0; t < 5; t++) { Q->dev[t] += Q->dnew[t]; Q->dnew[t] = 0; }
  }
  return 0;
}

static void play(Game *g, Result *R) {
  int np = g->np, cap = g_turncap ? g_turncap : 100 * np; draft(g);
  for (int p = 0; p < np; p++) {
    Player *P = &g->p[p]; int s = 0; for (int r = 0; r < 5; r++) s += P->inc[r]; R->open[p] = (float)s / 36.f; R->v1[p] = P->set[0]; R->v2[p] = P->set[1];
    Goal G[9]; int n = plans(g, p, G); if (n) memcpy(P->goal, COST[G[best_plan(G, n)].t], sizeof P->goal);
  }
  R->winner = -1; int t = 0;
  while (t < cap) { int me = t % np; t++; g->turnNo = t; if (turn(g, me)) { R->winner = me; break; } }
  if (g_check) verify(g);
  R->turns = t; for (int p = 0; p < np; p++) R->pts[p] = total(&g->p[p]);
  for (int r = 0; r < 5; r++) R->prod[r] = g->prod[r];
  if (g_log) { LOG("Z %d %d", R->winner, t); for (int p = 0; p < np; p++) LOG(" %d", R->pts[p]); LOG("\n"); }
}

/* ------------------------------------------ full recount of the state */
static int brute_trail(const Game *g, int me, int v, uint8_t *used) {
  int best = 0;
  for (int e = 0; e < g->b->ne; e++) if (g->eown[e] == me && !used[e] && (g->b->ev[e][0] == v || g->b->ev[e][1] == v)) {
    int u = g->b->ev[e][0] == v ? g->b->ev[e][1] : g->b->ev[e][0]; used[e] = 1;
    int l = 1 + ((g->vown[u] >= 0 && g->vown[u] != me) ? 0 : brute_trail(g, me, u, used)); used[e] = 0; if (l > best) best = l; }
  return best;
}
static void verify(const Game *g) {
  const Board *b = g->b; int dv[5] = {0}, lens[MAXP], mx = 0;
  for (int r = 0; r < 5; r++) { int s = g->bank[r]; MUST(s >= 0, "bank below zero"); for (int p = 0; p < g->np; p++) { MUST(g->p[p].h[r] >= 0, "negative hand"); s += g->p[p].h[r]; } MUST(s == g->cards0, "resource cards not conserved"); }
  for (int v = 0; v < b->nv; v++) {
    int fr = g->vown[v] < 0; for (int i = 0; i < b->vdeg[v]; i++) { if (g->vown[b->vv[v][i]] >= 0) fr = 0; if (g->vown[v] >= 0) MUST(g->vown[b->vv[v][i]] < 0, "distance rule"); }
    MUST(fr == g->vfree[v], "free-corner table"); }
  for (int p = 0; p < g->np; p++) {
    const Player *P = &g->p[p]; int inc[5] = {0}, blk[5] = {0}, ns = 0, nc = 0, nr = 0, n = 0, rt[5] = {4, 4, 4, 4, 4};
    for (int v = 0; v < b->nv; v++) if (g->vown[v] == p) {
      int c = g->vtyp[v]; if (c == 1) ns++; else nc++; int road = 0; for (int i = 0; i < b->vdeg[v]; i++) road |= g->eown[b->ve[v][i]] == p; MUST(road, "building without a road");
      for (int i = 0; i < b->vnh[v]; i++) { int h = b->vh[v][i]; if (b->hres[h] < 5) { inc[b->hres[h]] += c * b->hpip[h]; if (h == g->robber) blk[b->hres[h]] += c * b->hpip[h]; } }
      for (int r = 0; r < 5; r++) { int t = b->vharb[v] == 5 ? 3 : b->vharb[v] == r ? 2 : 4; if (t < rt[r]) rt[r] = t; } }
    for (int e = 0; e < b->ne; e++) nr += g->eown[e] == p;
    for (int r = 0; r < 5; r++) { n += P->h[r]; MUST(inc[r] == P->inc[r] && blk[r] == P->blk[r], "income table"); MUST(rt[r] == P->ratio[r], "harbor ratio"); }
    MUST(n == P->n, "hand count"); MUST(ns <= 5 && nc <= 4 && nr <= 15, "too many pieces"); MUST(ns + P->ns == 5 && nc + P->nc == 4 && nr + P->nr == 15, "piece supply");
    int L = 0; uint8_t used[MAXE] = {0}; for (int v = 0; v < b->nv; v++) { int t = brute_trail(g, p, v, used); if (t > L) L = t; } MUST(L == P->lr, "longest road length"); lens[p] = L; if (L > mx) mx = L;
    int vp = ns + 2 * nc + 2 * (g->lrOwner == p) + 2 * (g->laOwner == p); MUST(vp == P->vp, "visible points");
    for (int t = 0; t < 5; t++) { MUST(P->dev[t] >= 0 && P->dnew[t] >= 0, "negative dev cards"); dv[t] += P->dev[t] + P->dnew[t]; } }
  static const int D0[2][5] = {{14, 5, 2, 2, 2}, {20, 5, 3, 3, 3}};
  for (int t = 0; t < 5; t++) MUST(dv[t] + g->deck[t] + g->played[t] == D0[b->big][t], "dev cards not conserved");
  if (g->lrOwner >= 0) MUST(lens[g->lrOwner] == mx && mx >= 5, "longest road holder");
  else { int c = 0; for (int p = 0; p < g->np; p++) c += lens[p] == mx; MUST(mx < 5 || c > 1, "longest road unclaimed"); }
  int kmx = 0; for (int p = 0; p < g->np; p++) if (g->p[p].kn > kmx) kmx = g->p[p].kn;
  if (g->laOwner >= 0) MUST(g->p[g->laOwner].kn == kmx && kmx >= 3, "largest army holder"); else MUST(kmx < 3, "largest army unclaimed");
}

/* --------------------------------------------------------------- driver */
typedef struct { long games, fin, win[MAXP], dead, starved, abwin; double pts[MAXP], open[MAXP], turns, margin, osd, prod[5]; } Tally;

static void run_board(Board *b, int bi, int np, long games, uint64_t seed, int ab, Tally *A) {
  static Game g; static Tables tab; Result R; memset(A, 0, sizeof *A);
  for (int k = 0; k <= ab; k++) board_tables(b, &PV[k], k, &tab);
  b->t = &tab;
  for (long i = 0; i < games; i++) {
    uint64_t s = mix64(mix64(seed + 0x9E3779B97F4A7C15ull) ^ mix64((uint64_t)bi * 0xD1342543DE82EF95ull + 1) ^ mix64((uint64_t)i * 0xA0761D6478BD642Full + 2));
    uint8_t var[MAXP] = {0};
    if (ab) { /* half of the seats, drawn at random, play the challenger */
      Rng r = {mix64(s ^ 0x5bd1e995)}; for (int k = 0; k < np / 2;) { int p = (int)rndn(&r, (uint32_t)np); if (!var[p]) { var[p] = 1; k++; } } }
    if (g_log) fprintf(g_log, "# %d %ld %d\n", bi, i, np);
    new_game(&g, b, np, s, var); play(&g, &R);
    A->games++; A->turns += R.turns;
    float m = 0, sd = 0; for (int p = 0; p < np; p++) m += R.open[p]; m /= (float)np; for (int p = 0; p < np; p++) sd += (R.open[p] - m) * (R.open[p] - m);
    A->osd += sqrtf(sd / (float)np);
    int lo = 99, sec = -1; for (int p = 0; p < np; p++) { A->pts[p] += R.pts[p]; A->open[p] += R.open[p]; if (R.pts[p] < lo) lo = R.pts[p]; if (p != R.winner && R.pts[p] > sec) sec = R.pts[p]; }
    A->dead += lo <= 4;
    long tot = 0, mn = 1L << 40; for (int r = 0; r < 5; r++) { A->prod[r] += (double)R.prod[r]; tot += R.prod[r]; if (R.prod[r] < mn) mn = R.prod[r]; }
    A->starved += 10 * mn < tot; /* mn < (tot/5)/2 */
    if (R.winner >= 0) { A->fin++; A->win[R.winner]++; A->margin += R.pts[R.winner] - sec; A->abwin += var[R.winner]; }
    if (g_dump) { fprintf(g_dump, "%d %d", bi, R.winner); for (int p = 0; p < np; p++) fprintf(g_dump, " %d %d %d", R.v1[p], R.v2[p], R.pts[p]); fputc('\n', g_dump); }
  }
}

static void usage(void) {
  fprintf(stderr,
    "usage: sim boards.txt games_per_board seed [players] > per_board.csv\n"
    "  players: default 4 (base) or 6 (big)\n"
    "  --procs N    worker processes (default: all cores)\n"
    "  --check      recount the whole state after every step, abort on any rule break\n"
    "  --log FILE   write every event of every game (one process), for replay_check.py\n"
    "  --set a=x,.. change bot parameters for all seats (sensitivity runs)\n"
    "  --ab a=x,..  half the seats use the changed bot; prints its share of wins (50 = equal)\n"
    "  --cap N      turn limit (default 100 per player)\n"
    "  --dump FILE  openings and winner per game (one process)\n");
  exit(1);
}

int main(int argc, char **argv) {
  const char *pos[4] = {0}, *abs_ = NULL; int npos = 0, procs = (int)sysconf(_SC_NPROCESSORS_ONLN); PV[0] = PBASE;
  for (int i = 1; i < argc; i++) {
    if (!strcmp(argv[i], "--check")) g_check = 1;
    else if (!strcmp(argv[i], "--procs") && i + 1 < argc) procs = atoi(argv[++i]);
    else if (!strcmp(argv[i], "--cap") && i + 1 < argc) g_turncap = atoi(argv[++i]);
    else if (!strcmp(argv[i], "--set") && i + 1 < argc) set_params(&PV[0], argv[++i]);
    else if (!strcmp(argv[i], "--ab") && i + 1 < argc) abs_ = argv[++i];
    else if (!strcmp(argv[i], "--log") && i + 1 < argc) { g_log = fopen(argv[++i], "w"); if (!g_log) die("cannot write log"); procs = 1; }
    else if (!strcmp(argv[i], "--dump") && i + 1 < argc) { g_dump = fopen(argv[++i], "w"); if (!g_dump) die("cannot write dump"); procs = 1; }
    else if (argv[i][0] == '-' && argv[i][1] == '-') usage();
    else if (npos < 4) pos[npos++] = argv[i]; else usage();
  }
  if (npos < 3) usage();
  long games = atol(pos[1]); uint64_t seed = strtoull(pos[2], NULL, 10); int players = pos[3] ? atoi(pos[3]) : 0;
  if (games < 1) die("games_per_board must be at least 1");
  if (players && (players < 3 || players > MAXP)) die("players must be 3 to 6");
  if (procs < 1) procs = 1;
  PV[1] = PV[0]; if (abs_) set_params(&PV[1], abs_);
  for (int k = 2; k < 5; k++) for (int n = 0; n < 256; n++) DV[k][n] = (uint8_t)(n / k);

  FILE *f = fopen(pos[0], "r"); if (!f) die("cannot open the board file");
  Board *B = NULL; int nb = 0, capb = 0, odd = 0; char *line = NULL; size_t ln = 0;
  while (getline(&line, &ln, f) > 0) {
    if (nb == capb) { capb = capb ? capb * 2 : 64; void *nw; if (posix_memalign(&nw, 64, sizeof(Board) * (size_t)capb)) die("out of memory"); if (nb) memcpy(nw, B, sizeof(Board) * (size_t)nb); free(B); B = nw; }
    if (parse_board(line, &B[nb], &odd)) nb++;
  }
  fclose(f); free(line); if (!nb) die("no boards in the file");
  if (odd & 1) fprintf(stderr, "note: some boards do not have the official tile counts\n");
  if (odd & 2) fprintf(stderr, "note: some boards do not have the official number tokens\n");
  if (odd & 4) fprintf(stderr, "note: some boards do not have the standard outline\n");

  typedef struct { int next, bad; Tally t[]; } Shared;
  size_t sz = sizeof(Shared) + sizeof(Tally) * (size_t)nb;
  Shared *S = mmap(NULL, sz, PROT_READ | PROT_WRITE, MAP_SHARED | MAP_ANONYMOUS, -1, 0); if (S == MAP_FAILED) die("mmap failed");
  struct timespec a, z; clock_gettime(CLOCK_MONOTONIC, &a);
  if (procs > nb) procs = nb;
  for (int w = 0; w < procs; w++) {
    pid_t pid = procs == 1 ? 0 : fork(); if (pid < 0) die("fork failed");
    if (pid == 0) {
      for (int i; (i = __atomic_fetch_add(&S->next, 1, __ATOMIC_RELAXED)) < nb;)
        run_board(&B[i], i, players ? players : B[i].big ? 6 : 4, games, seed, abs_ != NULL, &S->t[i]);
      if (procs > 1) _exit(0);
    }
  }
  if (procs > 1) for (int w = 0; w < procs; w++) { int st; wait(&st); if (!WIFEXITED(st) || WEXITSTATUS(st)) S->bad = 1; }
  if (S->bad) die("a worker crashed; results discarded");
  if (g_log) fclose(g_log);
  if (g_dump) fclose(g_dump);
  clock_gettime(CLOCK_MONOTONIC, &z); double el = (double)(z.tv_sec - a.tv_sec) + 1e-9 * (double)(z.tv_nsec - a.tv_nsec);
  fprintf(stderr, "%d boards x %ld games in %.1f s = %.0f games/s\n", nb, games, el, (double)nb * (double)games / el);

  if (abs_) {
    double w = 0, n = 0, np = players ? players : B[0].big ? 6 : 4; for (int i = 0; i < nb; i++) { w += (double)S->t[i].abwin; n += (double)S->t[i].fin; }
    double half = (double)(int)(np / 2) / np; printf("challenger wins %.2f%% (fair share %.2f%%, se %.2f) over %.0f games: %s\n", 100 * w / n, 100 * half, 100 * sqrt(half * (1 - half) / n), n, abs_); return 0;
  }
  int mp = 0; for (int i = 0; i < nb; i++) { int p = players ? players : B[i].big ? 6 : 4; if (p > mp) mp = p; }
  printf("id,mode,players,games,finished"); for (int p = 1; p <= mp; p++) printf(",win%d", p); for (int p = 1; p <= mp; p++) printf(",pts%d", p);
  printf(",turns,margin,dead_share,open_sd"); for (int p = 1; p <= mp; p++) printf(",open%d", p); printf(",prod_wood,prod_brick,prod_sheep,prod_wheat,prod_ore,starved_share\n");
  for (int i = 0; i < nb; i++) {
    const Tally *t = &S->t[i]; double n = (double)t->games; int np = players ? players : B[i].big ? 6 : 4;
    printf("%s,%s,%d,%ld,%ld", B[i].id, B[i].big ? "big" : "base", np, t->games, t->fin);
    for (int p = 0; p < mp; p++) { if (p < np) printf(",%ld", t->win[p]); else printf(","); } for (int p = 0; p < mp; p++) { if (p < np) printf(",%.4f", t->pts[p] / n); else printf(","); }
    printf(",%.3f,%.4f,%.5f,%.5f", t->turns / n, t->fin ? t->margin / (double)t->fin : 0., (double)t->dead / n, t->osd / n);
    for (int p = 0; p < mp; p++) { if (p < np) printf(",%.5f", t->open[p] / n); else printf(","); }
    for (int r = 0; r < 5; r++) printf(",%.4f", t->prod[r] / n);
    printf(",%.5f\n", (double)t->starved / n);
  }
  return 0;
}
