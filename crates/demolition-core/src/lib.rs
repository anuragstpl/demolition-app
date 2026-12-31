//! Demolition Crew core: the jobs (which building, how big, how close the neighbours stand,
//! how much room the lot has, how many charges the crew gets), scoring and stars, coins,
//! upgrades and the player's progress. The charges, the collapse and the rubble happen on
//! screen in a physics world; the screens report how the job went and the core judges it.

mod rng;

use rng::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const STYLES: [&str; 5] = ["brick", "concrete", "office", "warehouse", "carpark"];
/// Building names by style (brick, concrete, office, warehouse, car park), then towers.
const NAMES: [[&str; 5]; 6] = [
    ["Corner Shop", "Old Post Office", "Station Hotel", "Printworks", "Victoria House"],
    ["Telephone Exchange", "Tax Office", "Bus Depot Offices", "Gasworks Block", "Council Annex"],
    ["Glassworks", "Harbour Offices", "Insurance House", "Ring Road Offices", "Quay Offices"],
    ["Mill Warehouse", "Tyre Works", "Grain Store", "Bottling Plant", "Rope Works"],
    ["Car Park B", "Market Car Park", "Park Lane Garage", "Ring Road Car Park", "Station Car Park"],
    ["The Old Tower Block", "Cinema Royal Tower", "Water Tower Flats", "Skyline House", "Beacon Point"],
];
const TIMES: [&str; 4] = ["morning", "noon", "golden", "dusk"];

/// Column grids, cycled through as the jobs go on (columns across, columns deep).
const GRIDS: [(u32, u32); 8] = [(2, 2), (3, 2), (2, 3), (3, 3), (4, 2), (3, 3), (4, 3), (4, 4)];

/// Upgrades: name, prices for each next level.
const UPGRADES: [(&str, &[u32]); 3] = [
    ("extra", &[150, 400, 900]),
    ("mats", &[120, 300, 600]),
    ("crew", &[200, 500, 1000]),
];

pub fn price(what: &str, have: u32) -> Option<u32> {
    let (_, p) = UPGRADES.iter().find(|(w, _)| *w == what)?;
    p.get(have as usize).copied()
}

#[derive(Serialize, Deserialize, Default, Clone, Copy)]
pub struct Upgrades {
    /// One more charge on every job.
    pub extra: u32,
    /// Blast mats: debris flies out less far.
    pub mats: u32,
    /// Clean-up crew: more coins from every job.
    pub crew: u32,
}

impl Upgrades {
    fn get(&self, w: &str) -> Option<u32> {
        match w {
            "extra" => Some(self.extra),
            "mats" => Some(self.mats),
            "crew" => Some(self.crew),
            _ => None,
        }
    }
}

#[derive(Serialize, Clone, Debug)]
pub struct Job {
    pub n: u32,
    pub name: String,
    pub style: String,
    pub time: String,
    /// Columns across (x) and deep (z), and how many floors.
    pub nx: u32,
    pub nz: u32,
    pub floors: u32,
    /// Distance between columns and the height of one floor, in metres.
    pub bay: f64,
    pub storey: f64,
    /// Charges the crew has for this job.
    pub charges: u32,
    /// Room between the building and the lot's edge on each side, in metres. Left and right
    /// end at a neighbour's wall when that side has one; the back is open lot.
    pub left: f64,
    pub right: f64,
    pub back: f64,
    /// Floors of the neighbours on each side (0 = no neighbour, an open fence).
    pub left_floors: u32,
    pub right_floors: u32,
    /// The share of the rubble that has to stay inside the lot for the third star.
    pub in_lot: f64,
    /// How hard the debris is thrown outward by a charge (blast mats lower it).
    pub fling: f64,
    /// A tall, narrow block to fell backward into a long lot.
    pub tower: bool,
}

impl Job {
    pub fn make(n: u32, up: &Upgrades) -> Job {
        let n = n.max(1);
        let mut r = Rng::new(0xDE30 + n as u64 * 7919);
        let tower = n % 6 == 0;
        let (nx, nz) = if tower { (2, 2) } else { GRIDS[((n - 1) as usize) % GRIDS.len()] };
        let floors = if tower {
            (7 + n / 4).min(14)
        } else {
            (3 + (n - 1) * 2 / 3).min(11)
        };
        let style = if tower {
            "concrete".to_string()
        } else {
            STYLES[((n - 1) as usize) % STYLES.len()].to_string()
        };
        let (row, i) = if tower {
            (5, (n / 6 - 1) as usize)
        } else {
            (((n - 1) % 5) as usize, ((n - 1) / 5) as usize)
        };
        let lap = (i / 5) as u32 + 1;
        let base = NAMES[row][i % 5];
        let name = if lap > 1 { format!("{base} {lap}") } else { base.to_string() };
        let storey = 2.8;
        let bay = if tower { 3.0 } else { 2.6 + r.f() * 0.4 };
        let k = (n as f64 - 1.0).min(30.0) / 30.0; // 0 → 1 over the first 31 jobs
        let gap = |r: &mut Rng| 3.4 - 2.2 * k + r.f() * 0.6;
        let (mut left, mut right) = (gap(&mut r), gap(&mut r));
        // the first jobs have one open side
        let (mut left_floors, mut right_floors) = (
            2 + r.range(0, 2) as u32 + (n / 6).min(4),
            2 + r.range(0, 2) as u32 + (n / 6).min(4),
        );
        if n <= 2 {
            right_floors = 0;
            right = 5.0;
        }
        if n == 1 {
            left_floors = 0;
            left = 5.0;
        }
        let height = floors as f64 * storey;
        let back = if tower { height * 1.1 } else { (6.0 - 4.0 * k).max(2.0) + r.f() };
        let columns = nx * nz;
        // a floor drops straight when more than two thirds of its columns go at once, so the
        // crew gets that many and a spare (no spare from job 16 on)
        let spare = if n < 16 { 1 } else { 0 };
        let charges = if tower { 3 } else { (columns * 7 + 9) / 10 + spare } + up.extra;
        let in_lot = if tower { 0.8 } else { 0.78 + 0.12 * k };
        Job {
            n,
            name,
            style,
            time: TIMES[(n as usize + 1) % TIMES.len()].to_string(),
            nx,
            nz,
            floors,
            bay,
            storey,
            charges,
            left,
            right,
            back,
            left_floors,
            right_floors,
            in_lot,
            fling: 1.0 - 0.22 * up.mats as f64,
            tower,
        }
    }

    /// Tonnes of rubble, for the running total (a rough figure for show).
    pub fn tonnes(&self) -> u32 {
        (self.nx * self.nz * self.floors) * 38
    }
}

/// Stars for a job: one for bringing it down (the highest piece left below 40% of the old
/// roof), one for not touching the neighbours, one for keeping enough rubble in the lot.
pub fn stars_for(height: f64, in_lot: f64, hits: u32, job: &Job) -> u8 {
    if height > 0.4 {
        return 0;
    }
    1 + (hits == 0) as u8 + (in_lot >= job.in_lot) as u8
}

pub fn coins_for(stars: u8, in_lot: f64, spare: u32, crew: u32) -> u32 {
    if stars == 0 {
        return 5;
    }
    let base = 20 + 20 * stars as u32 + 8 * spare + (in_lot.clamp(0.0, 1.0) * 20.0).round() as u32;
    base * (4 + crew) / 4
}

#[derive(Serialize, Deserialize, Default, Clone)]
pub struct Save {
    pub version: u32,
    pub level: u32,
    pub stars: Vec<u8>,
    pub coins: u32,
    pub up: Upgrades,
    pub jobs: u32,
    pub tonnes: u64,
    pub clean: u32,
    pub last_coins: u32,
    pub doubled: bool,
}

pub struct Game {
    pub save: Save,
    dirty: bool,
}

impl Game {
    pub fn load(json: Option<&str>) -> Game {
        let mut save: Save = json.and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        save.version = 1;
        if save.level == 0 {
            save.level = 1;
        }
        Game { save, dirty: false }
    }

    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.save).unwrap()
    }

    pub fn take_dirty(&mut self) -> bool {
        std::mem::take(&mut self.dirty)
    }

    fn job(&self, args: &Value) -> Result<Job, String> {
        let n = args["n"].as_u64().ok_or("Which job?")? as u32;
        if n == 0 || n > self.save.level {
            return Err("That job isn't open yet".into());
        }
        Ok(Job::make(n, &self.save.up))
    }

    fn state(&self) -> Value {
        let s = &self.save;
        let ups: Vec<Value> = UPGRADES
            .iter()
            .map(|(w, p)| {
                let have = s.up.get(w).unwrap_or(0);
                json!({"what": w, "have": have, "max": p.len(), "price": price(w, have)})
            })
            .collect();
        json!({
            "level": s.level,
            "stars": s.stars.iter().map(|&x| x as u32).sum::<u32>(),
            "starsByLevel": s.stars,
            "coins": s.coins,
            "upgrades": ups,
            "jobs": s.jobs,
            "tonnes": s.tonnes,
            "clean": s.clean,
            "canDouble": s.last_coins > 0 && !s.doubled,
        })
    }

    pub fn dispatch(&mut self, cmd: &str, args: &Value) -> Result<Value, String> {
        match cmd {
            "state" => Ok(self.state()),
            "job" => Ok(serde_json::to_value(self.job(args)?).unwrap()),
            "finish" => {
                let job = self.job(args)?;
                let height = args["height"].as_f64().ok_or("How high is what's left?")?.max(0.0);
                let in_lot = args["inLot"].as_f64().unwrap_or(0.0).clamp(0.0, 1.0);
                let hits = args["hits"].as_u64().unwrap_or(0) as u32;
                let used = args["used"].as_u64().ok_or("How many charges?")? as u32;
                let extra = args["bonus"].as_u64().unwrap_or(0) as u32;
                if used == 0 {
                    return Err("No charges were fired".into());
                }
                if used > job.charges + extra.min(1) {
                    return Err("More charges than the crew had".into());
                }
                let stars = stars_for(height, in_lot, hits, &job);
                let spare = (job.charges + extra.min(1)).saturating_sub(used);
                let coins = coins_for(stars, in_lot, spare, self.save.up.crew);
                let s = &mut self.save;
                let i = (job.n - 1) as usize;
                if s.stars.len() <= i {
                    s.stars.resize(i + 1, 0);
                }
                let best = stars > s.stars[i];
                s.stars[i] = s.stars[i].max(stars);
                if stars >= 1 {
                    s.jobs += 1;
                    s.tonnes += job.tonnes() as u64;
                    if stars == 3 {
                        s.clean += 1;
                    }
                    if job.n == s.level {
                        s.level += 1;
                    }
                }
                s.coins += coins;
                s.last_coins = coins;
                s.doubled = false;
                self.dirty = true;
                Ok(json!({
                    "stars": stars, "best": best, "passed": stars >= 1, "coins": coins,
                    "inLot": in_lot, "target": job.in_lot, "hits": hits, "used": used,
                    "charges": job.charges + extra.min(1), "tonnes": job.tonnes(), "next": job.n + 1,
                    "state": self.state(),
                }))
            }
            "double" => {
                let s = &mut self.save;
                if s.last_coins == 0 || s.doubled {
                    return Err("Nothing to double".into());
                }
                s.coins += s.last_coins;
                s.doubled = true;
                self.dirty = true;
                Ok(self.state())
            }
            "upgrade" => {
                let what = args["what"].as_str().unwrap_or("");
                let have = self.save.up.get(what).ok_or("No such upgrade")?;
                let p = price(what, have).ok_or("Already at the top")?;
                if self.save.coins < p {
                    return Err("Not enough coins yet".into());
                }
                self.save.coins -= p;
                match what {
                    "extra" => self.save.up.extra += 1,
                    "mats" => self.save.up.mats += 1,
                    _ => self.save.up.crew += 1,
                }
                self.dirty = true;
                Ok(self.state())
            }
            "reset" => {
                *self = Game::load(None);
                self.dirty = true;
                Ok(self.state())
            }
            _ => Err(format!("Unknown command {cmd}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(g: &mut Game, cmd: &str, a: Value) -> Value {
        g.dispatch(cmd, &a).unwrap()
    }

    #[test]
    fn jobs_grow_and_get_tighter() {
        let up = Upgrades::default();
        let a = Job::make(1, &up);
        let b = Job::make(25, &up);
        assert_eq!((a.nx, a.nz, a.floors), (2, 2, 3));
        assert_eq!(a.left_floors, 0);
        assert_eq!(a.right_floors, 0);
        assert!(b.floors > a.floors && b.left < a.left && b.right < a.right && b.in_lot > a.in_lot);
        assert!(b.left_floors > 0 && b.right_floors > 0);
        assert_eq!(Job::make(1, &up).name, "Corner Shop");
        assert_eq!(Job::make(5, &up).name, "Car Park B");
        assert_eq!(Job::make(5, &up).style, "carpark");
        assert_eq!(Job::make(6, &up).name, "The Old Tower Block");
        assert_eq!(Job::make(26, &up).name, "Corner Shop 2");
        // every sixth job is a tower to fell into a long lot
        let t = Job::make(6, &up);
        assert!(t.tower && t.nx == 2 && t.nz == 2 && t.back > t.floors as f64 * t.storey);
        // the same job is the same every time
        assert_eq!(Job::make(9, &up).bay, Job::make(9, &up).bay);
        for n in 1..60 {
            let j = Job::make(n, &up);
            assert!(j.charges >= 3 && j.floors <= 14 && j.left > 0.9 && j.right > 0.9);
        }
        let up2 = Upgrades { extra: 2, mats: 3, crew: 0 };
        let c = Job::make(4, &up2);
        assert_eq!(c.charges, Job::make(4, &up).charges + 2);
        assert!((c.fling - 0.34).abs() < 1e-9);
    }

    #[test]
    fn stars_and_coins() {
        let j = Job::make(3, &Upgrades::default());
        assert_eq!(stars_for(0.5, 1.0, 0, &j), 0);
        assert_eq!(stars_for(0.3, 0.5, 2, &j), 1);
        assert_eq!(stars_for(0.3, 0.5, 0, &j), 2);
        assert_eq!(stars_for(0.3, 0.95, 1, &j), 2);
        assert_eq!(stars_for(0.2, 0.95, 0, &j), 3);
        assert_eq!(coins_for(0, 1.0, 3, 0), 5);
        assert_eq!(coins_for(3, 1.0, 1, 0), 20 + 60 + 8 + 20);
        assert_eq!(coins_for(3, 1.0, 1, 2), (20 + 60 + 8 + 20) * 6 / 4);
    }

    #[test]
    fn finishing_jobs_opens_the_next() {
        let mut g = Game::load(None);
        assert!(g.dispatch("job", &json!({"n": 2})).is_err());
        let j = run(&mut g, "job", json!({"n": 1}));
        let charges = j["charges"].as_u64().unwrap();
        // still standing: no new job
        let r = run(&mut g, "finish", json!({"n": 1, "height": 0.8, "inLot": 1.0, "hits": 0, "used": 2}));
        assert_eq!(r["stars"], 0);
        assert_eq!(g.save.level, 1);
        // too many charges
        assert!(g.dispatch("finish", &json!({"n": 1, "height": 0.1, "inLot": 1.0, "hits": 0, "used": charges + 1})).is_err());
        // one more from the video is allowed
        assert!(g.dispatch("finish", &json!({"n": 1, "height": 0.1, "inLot": 1.0, "hits": 0, "used": charges + 1, "bonus": 1})).is_ok());
        assert_eq!(g.save.level, 2);
        let r = run(&mut g, "finish", json!({"n": 2, "height": 0.1, "inLot": 0.99, "hits": 0, "used": 1}));
        assert_eq!(r["stars"], 3);
        assert_eq!(r["next"], 3);
        assert_eq!(g.save.jobs, 2);
        assert_eq!(g.save.clean, 2);
        assert!(g.save.tonnes > 0);
        // replaying an old job keeps its best stars
        run(&mut g, "finish", json!({"n": 1, "height": 0.1, "inLot": 0.2, "hits": 3, "used": 1}));
        assert_eq!(g.save.stars[0], 3);
        assert_eq!(g.save.level, 3);
    }

    #[test]
    fn coins_upgrades_double_and_save() {
        let mut g = Game::load(None);
        assert!(g.dispatch("double", &json!({})).is_err());
        let r = run(&mut g, "finish", json!({"n": 1, "height": 0.1, "inLot": 1.0, "hits": 0, "used": 2}));
        let won = r["coins"].as_u64().unwrap() as u32;
        assert_eq!(g.save.coins, won);
        run(&mut g, "double", json!({}));
        assert_eq!(g.save.coins, won * 2);
        assert!(g.dispatch("double", &json!({})).is_err());
        g.save.coins = 10;
        assert!(g.dispatch("upgrade", &json!({"what": "crew"})).is_err());
        g.save.coins = 1000;
        run(&mut g, "upgrade", json!({"what": "extra"}));
        run(&mut g, "upgrade", json!({"what": "mats"}));
        assert_eq!(g.save.coins, 1000 - 150 - 120);
        assert_eq!(Job::make(1, &g.save.up).charges, Job::make(1, &Upgrades::default()).charges + 1);
        let saved = g.to_json();
        let g2 = Game::load(Some(&saved));
        assert_eq!(g2.save.up.extra, 1);
        assert_eq!(g2.save.level, 2);
        let mut g3 = Game::load(Some("not json"));
        assert_eq!(g3.save.level, 1);
        run(&mut g3, "reset", json!({}));
    }
}
