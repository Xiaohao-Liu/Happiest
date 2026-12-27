use std::collections::{BTreeSet, HashMap};
#[cfg(desktop)]
use std::path::Path;

use crate::session_removal::SessionRecord;
use serde::{Deserialize, Serialize};
#[cfg(desktop)]
use serde_json::{json, Value};

#[cfg(desktop)]
use crate::{credentials::account, session_removal, ssh::valid_session, SshError};

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub host: String,
    pub port: String,
    pub username: String,
    pub name: Option<String>,
    #[serde(default)]
    pub gateway_id: Option<String>,
    #[serde(default)]
    pub machine_group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tailscale: Option<crate::tailscale::NodeIdentity>,
    #[serde(default)]
    pub local: bool,
    #[serde(default)]
    pub updated_at: u64,
}

#[cfg(desktop)]
impl Profile {
    fn id(&self) -> Option<String> {
        let port = self.port.parse::<u16>().ok().filter(|port| *port > 0)?;
        let host = self.host.trim();
        let user = self.username.trim();
        (!self.local
            && !host.is_empty()
            && host.len() <= 253
            && !host
                .chars()
                .any(|c| c.is_whitespace() || c.is_control() || c == '/')
            && !user.is_empty()
            && user.len() <= 128
            && !user.chars().any(|c| c.is_whitespace() || c.is_control())
            && self.tailscale.as_ref().is_none_or(crate::tailscale::NodeIdentity::valid)
            && self.name.as_ref().is_none_or(|name| name.len() <= 256))
        .then(|| account(host, port, user))
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentSession {
    #[serde(flatten)]
    pub session: SessionRecord,
    pub last_opened_at: u64,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinRecord {
    #[serde(flatten)]
    pub session: SessionRecord,
    pub pinned: bool,
    pub updated_at: u64,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SpaceItem {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub appearance: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceAssignment {
    pub space: String,
    pub session: SessionRecord,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub archive: Option<ArchiveStamp>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveStamp {
    pub job: uuid::Uuid,
    pub at: u64,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SpaceView {
    pub group: String,
    pub tag: String,
}

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TiedMember {
    pub key: String,
    pub role: String,
}

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TiedGroup {
    pub id: String,
    pub members: Vec<TiedMember>,
    pub tags: Vec<String>,
    pub pinned: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_mode: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) routes: Option<Vec<crate::ssh::TiedRoute>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external: Option<TiedExternal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    council: Option<CouncilSettings>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CouncilSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    terminal: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    scope: Option<ContactScope>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    trusted: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    share: Option<SharedTopic>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct ContactScope {
    mode: String,
    ids: Vec<String>,
}

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SharedTopic {
    text: String,
    updated_at: u64,
    grant: String,
}

#[cfg(desktop)]
impl CouncilSettings {
    fn valid(&self, group: &str) -> bool {
        if let Some(scope) = &self.scope {
            if scope.ids.len() > 256 || !match scope.mode.as_str() {
                "all" | "trusted" => scope.ids.is_empty(),
                "spaces" => scope.ids.iter().all(|id| !id.is_empty() && id.len() <= 128 && !id.chars().any(char::is_control)),
                "groups" => scope.ids.iter().all(|id| id != group && uuid::Uuid::parse_str(id).is_ok()),
                _ => false,
            } {
                return false;
            }
        }
        self.share.as_ref().is_none_or(|share| {
            share.updated_at > 0 && share.updated_at <= 9_007_199_254_740_991
                && !share.text.trim().is_empty() && share.text.chars().count() <= 360 && !share.text.chars().any(char::is_control)
                && !share.grant.is_empty() && share.grant.len() <= 2048 && !share.grant.chars().any(char::is_control)
        })
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TiedExternal {
    pub name: String,
    pub description: String,
    pub liaison: String,
    pub targets: Vec<String>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SharedSpaces {
    pub items: Vec<SpaceItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active: Option<String>,
    pub assignments: HashMap<String, SpaceAssignment>,
    pub views: HashMap<String, SpaceView>,
    pub collapsed_groups: Vec<String>,
    pub pinned_groups: Vec<String>,
    pub ties: Vec<TiedGroup>,
    pub tie_edits: HashMap<String, u64>,
    pub tie_removals: HashMap<String, u64>,
    pub updated_at: u64,
}

#[cfg(desktop)]
impl SharedSpaces {
    fn merge_ties(&self, incoming: Self) -> Option<Self> {
        let new_spaces = incoming.updated_at > self.updated_at;
        let (base, other) = if new_spaces { (&incoming, self) } else { (self, &incoming) };
        let mut groups: HashMap<_, _> = self.ties.iter().map(|group| (group.id.as_str(), group.clone())).collect();
        let mut merged = base.clone();
        merged.active = None;
        merged.tie_edits = self.tie_edits.clone();
        merged.tie_removals = self.tie_removals.clone();
        for (id, revision) in &incoming.tie_removals {
            let removal = merged.tie_removals.entry(id.clone()).or_default();
            *removal = (*removal).max(*revision);
        }
        for group in &incoming.ties {
            let id = group.id.as_str();
            let previous = merged.tie_edits.get(id).copied().unwrap_or_default();
            let revision = incoming.tie_edits.get(id).copied().unwrap_or_default();
            if merged.tie_removals.get(id).is_some_and(|removed| revision <= *removed) {
                continue;
            }
            if revision > previous || (revision == previous && !groups.contains_key(id)) {
                let mut group = group.clone();
                // Legacy clients omit the profile. An explicit clear is an empty profile.
                if group.external.is_none() {
                    group.external = groups.get(id).and_then(|saved| saved.external.clone());
                }
                groups.insert(id, group);
                if revision > 0 {
                    merged.tie_edits.insert(id.to_owned(), revision);
                }
            } else if revision == previous && group.external.is_some() {
                if let Some(saved) = groups.get_mut(id).filter(|saved| saved.external.is_none()) {
                    saved.external = group.external.clone();
                }
            }
        }
        for (id, revision) in &merged.tie_removals {
            if *revision >= merged.tie_edits.get(id).copied().unwrap_or_default() {
                groups.remove(id.as_str());
                merged.tie_edits.insert(id.clone(), *revision);
            }
        }
        let spaces: std::collections::HashSet<_> = base.items.iter().map(|item| item.id.as_str()).collect();
        let mut candidates: Vec<_> = groups.into_values().collect();
        candidates.sort_by(|left, right| {
            merged.tie_edits.get(&right.id).copied().unwrap_or_default()
                .cmp(&merged.tie_edits.get(&left.id).copied().unwrap_or_default())
                .then_with(|| left.id.cmp(&right.id))
        });
        let mut used = std::collections::HashSet::new();
        merged.ties.clear();
        for mut group in candidates {
            let records = group.members.iter().map(|member| {
                base.assignments.get(&member.key).or_else(|| other.assignments.get(&member.key))
            }).collect::<Option<Vec<_>>>();
            let Some(records) = records else { continue };
            let Some(anchor) = records.first() else { continue };
            if group.members.iter().any(|member| used.contains(&member.key))
                || records.iter().any(|record| record.session.machine_id != anchor.session.machine_id) {
                continue;
            }
            let fallback = base.items.first().map(|item| item.id.as_str()).unwrap_or("default");
            let space = if spaces.contains(anchor.space.as_str()) { anchor.space.as_str() } else { fallback };
            for (member, record) in group.members.iter().zip(records) {
                used.insert(member.key.clone());
                let mut assignment = record.clone();
                assignment.space = space.to_owned();
                merged.assignments.insert(member.key.clone(), assignment);
            }
            group.clear_missing_liaison();
            merged.ties.push(group);
        }
        (new_spaces || merged.ties != self.ties || merged.tie_edits != self.tie_edits
            || merged.tie_removals != self.tie_removals)
            .then_some(merged).filter(Self::valid)
    }

    fn prune_removed(&mut self, removed: &BTreeSet<String>) {
        self.assignments.retain(|key, _| !removed.contains(key));
        self.ties.retain_mut(|group| {
            group.members.retain(|member| !removed.contains(&member.key));
            group.clear_missing_liaison();
            if let Some(routes) = &mut group.routes {
                routes.retain(|route| !removed.contains(&route.from) && !removed.contains(&route.to));
            }
            group.members.len() >= 2
        });
        self.collapsed_groups.retain(|key| key.strip_prefix("tied:")
            .is_none_or(|id| self.ties.iter().any(|group| group.id == id)));
    }

    pub(super) fn valid(&self) -> bool {
        if self.items.is_empty()
            || self.items.len() > 32 + usize::from(self.items.iter().any(|item| item.id == "archive"))
            || self.assignments.len() > 4096
            || self.views.len() > 32
            || self.collapsed_groups.len() > 2048
            || self.pinned_groups.len() > 2048
        {
            return false;
        }
        let mut ids = std::collections::HashSet::new();
        for space in &self.items {
            if space.id.is_empty()
                || space.id.len() > 128
                || space.id.chars().any(char::is_control)
                || space.name.trim().is_empty()
                || space.name.len() > 160
                || space.name.chars().any(char::is_control)
                || space.color.as_deref().is_some_and(|color| {
                    !matches!(
                        color,
                        "default" | "indigo" | "blue" | "cyan" | "teal" | "green" | "lime"
                            | "amber" | "orange" | "red" | "rose" | "slate"
                    )
                })
                || space.appearance.as_deref().is_some_and(|mode| {
                    !matches!(mode, "light" | "dark")
                })
                || !ids.insert(space.id.as_str())
            {
                return false;
            }
        }
        for (key, assignment) in &self.assignments {
            let session = &assignment.session;
            if key.is_empty()
                || key.len() > 2048
                || !ids.contains(assignment.space.as_str())
                || session.machine_id.is_empty()
                || session.machine_id.len() > 1024
                || !valid_session(&session.id)
                || session.cwd.len() > 4096
                || session
                    .title
                    .as_ref()
                    .is_some_and(|title| title.len() > 512)
            {
                return false;
            }
        }
        let mut tied_members = std::collections::HashSet::new();
        let mut tied_ids = std::collections::HashSet::new();
        if self.ties.len() > 128 || self.tie_edits.len() > 4096 || self.tie_removals.len() > 4096
            || self.tie_edits.iter().chain(&self.tie_removals).any(|(id, revision)| {
                uuid::Uuid::parse_str(id).is_err() || *revision == 0 || *revision > self.updated_at
            }) {
            return false;
        }
        for tie in &self.ties {
            if uuid::Uuid::parse_str(&tie.id).is_err()
                || !tied_ids.insert(&tie.id)
                || !(2..=24).contains(&tie.members.len())
                || tie.routes.as_ref().is_some_and(|routes| routes.len() > 276
                    || !crate::ssh::valid_tied_routes(routes, tie.members.iter().map(|member| member.key.as_str())))
                || tie.council.as_ref().is_some_and(|settings| !settings.valid(&tie.id))
                || tie.external.as_ref().is_some_and(|external| external.name.chars().count() > 32
                    || !external.name.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))
                    || external.description.chars().count() > 80 || external.description.chars().any(char::is_control)
                    || external.liaison.len() > 2048 || external.targets.len() > 32
                    || external.targets.iter().any(|id| id == &tie.id || uuid::Uuid::parse_str(id).is_err()))
                || tie.tags.len() > 12
                || tie.tags.iter().any(|tag| tag.len() > 144)
            {
                return false;
            }
            let Some(anchor) = self.assignments.get(&tie.members[0].key) else {
                return false;
            };
            for member in &tie.members {
                if member.role.len() > 320
                    || !tied_members.insert(&member.key)
                    || !self.assignments.get(&member.key).is_some_and(|assignment| {
                        assignment.space == anchor.space && assignment.session.machine_id == anchor.session.machine_id
                    })
                {
                    return false;
                }
            }
        }
        for (space, view) in &self.views {
            if !ids.contains(space.as_str())
                || !matches!(view.group.as_str(), "all" | "group" | "folders")
                || view.tag.len() > 256
            {
                return false;
            }
        }
        self.collapsed_groups
            .iter()
            .chain(&self.pinned_groups)
            .all(|group| {
                !group.is_empty() && group.len() <= 32768 && !group.chars().any(char::is_control)
            })
    }
}

#[cfg(desktop)]
impl TiedGroup {
    fn clear_missing_liaison(&mut self) {
        if let Some(external) = &mut self.external {
            if !self.members.iter().any(|member| member.key == external.liaison) {
                external.liaison.clear();
            }
        }
    }
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Metadata {
    pub profiles: Vec<Profile>,
    pub recent: Vec<RecentSession>,
    #[serde(default)]
    pub pins: Vec<PinRecord>,
    #[serde(default)]
    pub spaces: Option<SharedSpaces>,
    #[serde(default)]
    pub session_removals: BTreeSet<String>,
    /// Machine id -> removal time (ms). A profile survives only when it was saved after its removal,
    /// so re-adding the same machine later works and stale copies on other devices do not revive it.
    #[serde(default)]
    pub machine_removals: std::collections::BTreeMap<String, u64>,
}

#[cfg(desktop)]
#[derive(Clone, Deserialize, Serialize)]
pub struct SessionDetails {
    pub name: String,
    pub tags: Vec<String>,
}

#[cfg(desktop)]
#[derive(Deserialize, Serialize)]
pub struct LocalMac {
    pub name: String,
    pub username: String,
    pub sessions: Vec<RecentSession>,
}

#[cfg(desktop)]
#[derive(Default)]
pub struct Published {
    pub metadata: Metadata,
    pub details: HashMap<String, SessionDetails>,
    pub mac: Option<LocalMac>,
    pub session_catalog: HashMap<String, Vec<SessionRecord>>,
    pub todos: tokio::sync::watch::Sender<Option<crate::todos::SharedTodos>>,
    pub skills: serde_json::Value,
    pub tied_bridges: serde_json::Value,
    pub tied_bridge_relay: Option<(String, std::time::Instant)>,
    /// Pending Tied Room decision cards, for phone notifications.
    pub room_asks: serde_json::Value,
}

#[cfg(desktop)]
impl Published {
    pub(super) fn prune_removed(&mut self) {
        let machines: std::collections::HashSet<_> = self.metadata.profiles.iter().filter_map(Profile::id).collect();
        self.session_catalog.retain(|machine, _| machines.contains(machine));
        let removed = &self.metadata.session_removals;
        self.details.retain(|key, _| !removed.contains(key));
        if let Some(mac) = &mut self.mac {
            mac.sessions.retain(|entry| !removed.contains(&entry.session.key()));
        }
        for sessions in self.session_catalog.values_mut() {
            sessions.retain(|entry| !removed.contains(&entry.key()));
        }
    }

    pub fn update_session_catalog(&mut self, catalog: HashMap<String, Vec<SessionRecord>>) {
        let machine_ids: std::collections::HashSet<_> =
            self.metadata.profiles.iter().filter_map(Profile::id).collect();
        for (machine, mut sessions) in catalog {
            if !machine_ids.contains(&machine) {
                continue;
            }
            sessions.retain(|item| {
                item.machine_id == machine
                    && valid_session(&item.id)
                    && item.cwd.len() <= 4096
                    && item.title.as_ref().is_none_or(|title| title.len() <= 512)
            });
            sessions.truncate(32);
            self.session_catalog.insert(machine, sessions);
        }
    }

    pub fn merge(&mut self, path: &Path, incoming: Metadata) -> Result<bool, SshError> {
        if incoming.profiles.len() > 128 || incoming.recent.len() > 64 || incoming.pins.len() > 4096
        {
            return Err("同步记录超出上限。".into());
        }
        let mut next = self.metadata.clone();
        let old_removals = next.session_removals.len();
        next.session_removals.extend(incoming.session_removals.into_iter()
            .filter(|key| session_removal::parse_key(key).is_some()));
        let mut changed = old_removals != next.session_removals.len();
        for (id, removed_at) in incoming.machine_removals.into_iter().take(256) {
            if id.len() > 600 || removed_at == 0 {
                continue;
            }
            let entry = next.machine_removals.entry(id).or_default();
            if removed_at > *entry {
                *entry = removed_at;
                changed = true;
            }
        }
        if next.machine_removals.len() > 256 {
            return Err("同步移除记录已满。".into());
        }
        let machine_removals = next.machine_removals.clone();
        let kept = |profile: &Profile| profile.id()
            .is_none_or(|id| machine_removals.get(&id).is_none_or(|removed_at| profile.updated_at > *removed_at));
        let before = next.profiles.len();
        next.profiles.retain(|profile| kept(profile));
        changed |= before != next.profiles.len();
        let removed = &next.session_removals;
        next.recent.retain(|entry| !removed.contains(&entry.session.key()));
        next.pins.retain(|entry| !removed.contains(&entry.session.key()));
        for profile in incoming.profiles {
            let Some(id) = profile.id() else { continue };
            if !kept(&profile) {
                continue;
            }
            if let Some(existing) = next
                .profiles
                .iter_mut()
                .find(|p| p.id().as_ref() == Some(&id))
            {
                if profile.updated_at > existing.updated_at {
                    *existing = profile;
                    changed = true;
                }
            } else if next.profiles.len() < 128 {
                next.profiles.push(profile);
                changed = true;
            }
        }
        let machine_ids: std::collections::HashSet<_> =
            next.profiles.iter().filter_map(Profile::id).collect();
        let before = next.recent.len();
        next.recent.retain(|entry| machine_ids.contains(&entry.session.machine_id));
        changed |= before != next.recent.len();
        for entry in incoming.recent {
            let session = &entry.session;
            if removed.contains(&session.key()) || !machine_ids.contains(&session.machine_id)
                || !valid_session(&session.id)
                || session.cwd.len() > 4096
                || session
                    .title
                    .as_ref()
                    .is_some_and(|title| title.len() > 512)
            {
                continue;
            }
            if let Some(existing) = next.recent.iter_mut().find(|item| {
                item.session.id == session.id && item.session.machine_id == session.machine_id
            }) {
                if entry.last_opened_at > existing.last_opened_at {
                    *existing = entry;
                    changed = true;
                }
            } else {
                next.recent.push(entry);
                changed = true;
            }
        }
        let mut pins: std::collections::BTreeMap<_, _> = next
            .pins
            .drain(..)
            .filter(|pin| pin.session.machine_id == "local" || machine_ids.contains(&pin.session.machine_id))
            .map(|pin| {
                (
                    (pin.session.machine_id.clone(), pin.session.id.clone()),
                    pin,
                )
            })
            .collect();
        for pin in incoming.pins {
            let session = &pin.session;
            if removed.contains(&session.key()) || (session.machine_id != "local" && !machine_ids.contains(&session.machine_id))
                || !valid_session(&session.id)
                || session.cwd.len() > 4096
                || session
                    .title
                    .as_ref()
                    .is_some_and(|title| title.len() > 512)
            {
                continue;
            }
            let key = (session.machine_id.clone(), session.id.clone());
            match pins.entry(key) {
                std::collections::btree_map::Entry::Occupied(mut entry) => {
                    let current = entry.get();
                    if (pin.updated_at, !pin.pinned) > (current.updated_at, !current.pinned) {
                        entry.insert(pin);
                        changed = true;
                    }
                }
                std::collections::btree_map::Entry::Vacant(entry) => {
                    entry.insert(pin);
                    changed = true;
                }
            }
        }
        if pins.len() > 4096 {
            return Err("同步置顶记录已满。".into());
        }
        next.pins = pins.into_values().collect();
        if let Some(mut spaces) = incoming.spaces.filter(SharedSpaces::valid) {
            spaces.active = None;
            let merged = match &next.spaces {
                Some(current) => current.merge_ties(spaces),
                None => Some(spaces),
            };
            if let Some(mut spaces) = merged {
                spaces.active = None;
                next.spaces = Some(spaces);
                changed = true;
            }
        }
        if changed {
            if let Some(spaces) = &mut next.spaces {
                spaces.prune_removed(removed);
            }
            next.recent
                .sort_by_key(|entry| std::cmp::Reverse(entry.last_opened_at));
            next.recent.truncate(64);
            super::save(path, &next)?;
            self.metadata = next;
            self.prune_removed();
        }
        Ok(changed)
    }

    pub fn snapshot(&mut self, terminal_allowed: bool) -> Value {
        self.prune_removed();
        let details: HashMap<_, _> = self
            .details
            .iter()
            .filter(|(key, _)| {
                serde_json::from_str::<[String; 2]>(key)
                    .is_ok_and(|[id, _]| id != "local" || terminal_allowed)
            })
            .collect();
        json!({
            "profiles": self.metadata.profiles,
            "recent": self.metadata.recent,
            "pins": self.metadata.pins,
            "spaces": self.metadata.spaces,
            "details": details,
            "sessionRemovals": self.metadata.session_removals,
            "machineRemovals": self.metadata.machine_removals,
            "mac": self.mac,
            "sessionCatalog": self.session_catalog,
            "listings": {},
            "roomAsks": if self.room_asks.is_array() { self.room_asks.clone() } else { json!([]) },
        })
    }
}

#[cfg(all(test, desktop))]
mod tied_sync_tests {
    use super::*;

    const GROUP: &str = "2363140b-c4a9-4f97-82d1-fc6f6bab5ae3";

    fn state() -> SharedSpaces {
        let mut spaces: SharedSpaces = serde_json::from_value(json!({
            "items": [{"id":"default","name":"Main"},{"id":"work","name":"Work"}],
            "active": "default",
            "updatedAt": 10
        })).unwrap();
        let mut members = Vec::new();
        for (id, role) in [
            ("claude-b6ca69bc-33a7-42ba-b2ad-6de83d468168", "Ideation"),
            ("claude-dbbc613e-4cfc-4030-992a-5c1fd074fd23", "Audit"),
        ] {
            let key = serde_json::to_string(&["local", id]).unwrap();
            let assignment: SpaceAssignment = serde_json::from_value(json!({
                "space": "default",
                "session": {"machineId":"local","id":id,"title":null,"cwd":"/project","agent":"claude","createdAt":null}
            })).unwrap();
            spaces.assignments.insert(key.clone(), assignment);
            members.push(TiedMember { key, role: role.to_owned() });
        }
        spaces.ties.push(TiedGroup {
            id: GROUP.to_owned(), tags: vec!["Latent".to_owned()], pinned: false,
            members, auto_mode: None, routes: None, external: None, council: None,
        });
        spaces.tie_edits.insert(GROUP.to_owned(), 10);
        assert!(spaces.valid());
        spaces
    }

    #[test]
    fn council_fields_round_trip_without_broadening_access() {
        let mut raw = serde_json::to_value(state()).unwrap();
        let scope = json!({"mode":"spaces","ids":["work"]});
        raw["ties"][0]["council"] = json!({"scope":scope,"terminal":false});
        let shared: SharedSpaces = serde_json::from_value(raw.clone()).unwrap();
        assert!(shared.valid());
        assert_eq!(serde_json::to_value(&shared).unwrap()["ties"][0]["council"]["terminal"], false);
        assert_eq!(serde_json::to_value(shared).unwrap()["ties"][0]["council"]["scope"], scope);
        raw["ties"][0]["council"] = json!({"scope":{"mode":"all","ids":[]}});
        let all: SharedSpaces = serde_json::from_value(raw.clone()).unwrap();
        assert!(all.valid());
        for invalid in [json!({"scope":{"mode":"all","ids":["work"]}}),
                        json!({"scope":{"mode":"trusted","ids":["work"]}}),
                        json!({"scope":{"mode":"groups","ids":["bad"]}}),
                        json!({"share":{"text":"private\nnotes","updatedAt":3,"grant":"x"}}),
                        json!({"share":{"text":"x","updatedAt":0,"grant":"x"}})] {
            raw["ties"][0]["council"] = invalid;
            assert!(!serde_json::from_value::<SharedSpaces>(raw.clone()).is_ok_and(|s| s.valid()));
        }
    }

    #[test]
    fn newer_legacy_space_snapshot_cannot_delete_ties() {
        let mac = state();
        let mut phone = mac.clone();
        phone.updated_at = 21;
        phone.active = Some("work".to_owned());
        phone.ties.clear();
        phone.tie_edits.clear();
        phone.assignments.remove(&mac.ties[0].members[1].key);
        let merged = mac.merge_ties(phone).unwrap();
        assert_eq!(merged.active, None);
        assert_eq!(merged.updated_at, 21);
        assert_eq!(merged.tie_edits[GROUP], 10);
        assert!(merged.ties == mac.ties);
        assert_eq!(merged.assignments.len(), 2);
    }

    #[test]
    fn tied_settings_round_trip_and_legacy_edits_preserve_the_bridge_profile() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("workspace.json");
        let mut mac = state();
        let group = &mut mac.ties[0];
        let liaison = group.members[0].key.clone();
        let target = group.members[1].key.clone();
        group.routes = Some(vec![crate::ssh::TiedRoute { from: liaison.clone(), to: target }]);
        group.external = Some(TiedExternal {
            name: "Research".into(), description: "Review the results".into(), liaison: liaison.clone(),
            targets: vec!["10000000-0000-4000-8000-000000000002".into()],
        });
        let mut host = Published::default();
        assert!(host.merge(&path, Metadata { spaces: Some(mac.clone()), ..Metadata::default() }).unwrap());
        let mut phone: SharedSpaces = serde_json::from_value(host.snapshot(true)["spaces"].clone()).unwrap();
        assert!(phone.ties == mac.ties);
        phone.updated_at += 1;
        phone.tie_edits.insert(GROUP.into(), phone.updated_at);
        phone.ties[0].members[0].role = "Phone role".into();
        phone.ties[0].tags = vec!["Updated".into()];
        phone.ties[0].external = None;
        assert!(host.merge(&path, Metadata { spaces: Some(phone), ..Metadata::default() }).unwrap());
        let saved: SharedSpaces = serde_json::from_value(host.snapshot(true)["spaces"].clone()).unwrap();
        assert_eq!(saved.ties[0].members[0].role, "Phone role");
        assert_eq!(saved.ties[0].tags, vec!["Updated"]);
        assert!(saved.ties[0].routes == mac.ties[0].routes);
        assert!(saved.ties[0].external == mac.ties[0].external);
        assert!(!host.merge(&path, Metadata { spaces: Some(mac), ..Metadata::default() }).unwrap());
    }

    #[test]
    fn repairs_missing_tied_external_at_the_same_revision() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("workspace.json");
        let mut mac = state();
        let mut phone = mac.clone();
        mac.ties[0].external = Some(TiedExternal {
            name: "Research".into(), description: "Review results".into(),
            liaison: mac.ties[0].members[0].key.clone(),
            targets: vec!["10000000-0000-4000-8000-000000000002".into()],
        });
        let mut host = Published::default();
        let update = |spaces| Metadata { spaces: Some(spaces), ..Metadata::default() };
        host.merge(&path, update(phone.clone())).unwrap();
        assert!(host.merge(&path, update(mac.clone())).unwrap());
        assert!(!host.merge(&path, update(phone.clone())).unwrap());

        let mut restarted = Published { metadata: super::super::load(&path).unwrap(), ..Published::default() };
        let response: SharedSpaces = serde_json::from_value(restarted.snapshot(true)["spaces"].clone()).unwrap();
        assert!(response.ties == mac.ties);
        assert_eq!(response.tie_edits, phone.tie_edits);
        assert_eq!(response.updated_at, phone.updated_at);

        // An explicit clear must survive a stale snapshot.
        phone.updated_at += 1;
        phone.tie_edits.insert(GROUP.into(), phone.updated_at);
        phone.ties[0].external = Some(TiedExternal {
            name: String::new(), description: String::new(), liaison: String::new(), targets: vec![],
        });
        assert!(host.merge(&path, update(phone.clone())).unwrap());
        assert!(!host.merge(&path, update(mac)).unwrap());
        assert!(host.metadata.spaces.unwrap().ties == phone.ties);
    }

    #[test]
    fn tied_fold_syncs_and_is_removed_when_the_group_dissolves() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("workspace.json");
        let mut phone = state();
        let key = format!("tied:{GROUP}");
        phone.collapsed_groups = vec![key.clone(), "pinned".into()];
        let mut host = Published::default();
        host.merge(&path, Metadata { spaces: Some(phone.clone()), ..Metadata::default() }).unwrap();
        assert_eq!(host.snapshot(true)["spaces"]["collapsedGroups"], json!([&key, "pinned"]));
        assert!(host.snapshot(true)["spaces"].get("active").is_none());

        let mut restarted = Published { metadata: super::super::load(&path).unwrap(), ..Published::default() };
        phone.updated_at += 1;
        phone.tie_removals.insert(GROUP.into(), phone.updated_at);
        phone.ties.clear();
        restarted.merge(&path, Metadata { spaces: Some(phone), ..Metadata::default() }).unwrap();
        assert_eq!(restarted.snapshot(true)["spaces"]["collapsedGroups"], json!(["pinned"]));
    }

    #[test]
    fn machine_group_routes_round_trip_through_paired_profiles() {
        let profile: Profile = serde_json::from_value(json!({"host":"node","port":"2200","username":"worker", "name":null,
            "gatewayId":"[\"gateway\",22,\"dev\"]","machineGroup":"Compute"})).unwrap();
        let value = serde_json::to_value(profile).unwrap();
        assert_eq!(value["gatewayId"], "[\"gateway\",22,\"dev\"]");
        assert_eq!(value["machineGroup"], "Compute");
    }

    #[test]
    fn tailscale_profile_keeps_identity_across_workspace_sync() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("workspace.json");
        let profile: Profile = serde_json::from_value(json!({
            "host": "node.example.ts.net", "port": "22", "username": "worker", "name": "Node",
            "tailscale": {"nodeId": "node123", "dnsName": "node.example.ts.net"}
        })).unwrap();
        let mut host = Published::default();
        host.merge(&path, Metadata { profiles: vec![profile], ..Metadata::default() }).unwrap();
        assert_eq!(host.snapshot(true)["profiles"][0]["tailscale"]["nodeId"], "node123");
        assert_eq!(host.snapshot(true)["profiles"][0]["tailscale"]["dnsName"], "node.example.ts.net");
    }

    #[test]
    fn removed_machine_stays_removed_until_it_is_added_again() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("workspace.json");
        let profile = |updated_at| Profile {
            host: "gpu.example".into(), port: "22".into(), username: "liu".into(), name: None, gateway_id: None, machine_group: None, tailscale: None, local: false, updated_at,
        };
        let id = profile(1).id().unwrap();
        let mut host = Published::default();
        host.merge(&path, Metadata { profiles: vec![profile(10)], ..Metadata::default() }).unwrap();
        assert_eq!(host.metadata.profiles.len(), 1);

        host.merge(&path, Metadata { machine_removals: [(id.clone(), 20)].into(), ..Metadata::default() }).unwrap();
        assert!(host.metadata.profiles.is_empty());
        // A phone that still has the old copy cannot bring it back.
        host.merge(&path, Metadata { profiles: vec![profile(10)], ..Metadata::default() }).unwrap();
        assert!(host.metadata.profiles.is_empty());
        assert_eq!(host.snapshot(true)["machineRemovals"][&id], json!(20));
        // Adding the machine again later saves a newer profile, which wins.
        host.merge(&path, Metadata { profiles: vec![profile(30)], ..Metadata::default() }).unwrap();
        assert_eq!(host.metadata.profiles.len(), 1);
    }

    #[test]
    fn explicit_unlink_sticks_even_when_a_stale_snapshot_has_a_newer_space_version() {
        let original = state();
        let mut removal = original.clone();
        removal.updated_at = 11;
        removal.ties.clear();
        removal.tie_edits.insert(GROUP.to_owned(), 11);
        removal.tie_removals.insert(GROUP.to_owned(), 11);
        let removed = original.merge_ties(removal).unwrap();

        let mut stale_phone = original;
        stale_phone.updated_at = 21;
        let merged = removed.merge_ties(stale_phone).unwrap();
        assert!(merged.ties.is_empty());
        assert_eq!(merged.tie_edits[GROUP], 11);
        assert_eq!(merged.updated_at, 21);
    }

    #[test]
    fn removed_session_stays_out_of_spaces_and_ties_after_sync_and_restart() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("workspace.json");
        let original = state();
        let key = original.ties[0].members[0].key.clone();
        let mut host = Published::default();
        host.merge(&path, Metadata { spaces: Some(original.clone()), ..Metadata::default() }).unwrap();
        host.merge(&path, Metadata {
            session_removals: [key.clone()].into_iter().collect(), ..Metadata::default()
        }).unwrap();

        let mut restarted = Published { metadata: super::super::load(&path).unwrap(), ..Published::default() };
        let mut stale = original;
        stale.updated_at = 100;
        stale.tie_edits.insert(GROUP.into(), 100);
        restarted.merge(&path, Metadata { spaces: Some(stale), ..Metadata::default() }).unwrap();

        let current = restarted.metadata.spaces.unwrap();
        assert_eq!(current.updated_at, 100);
        assert!(!current.assignments.contains_key(&key));
        assert_eq!(current.assignments.len(), 1);
        assert!(current.ties.is_empty());
    }

    #[test]
    fn missing_group_with_retained_edit_stamp_does_not_unlink() {
        let original = state();
        let mut incomplete = original.clone();
        incomplete.updated_at = 21;
        incomplete.ties.clear();
        incomplete.assignments.remove(&original.ties[0].members[1].key);
        let merged = original.merge_ties(incomplete.clone()).unwrap();
        assert!(merged.ties == original.ties);
        assert_eq!(merged.assignments.len(), 2);
        // The same edit can also recover the complete relation if the omission arrived first.
        let recovered = incomplete.merge_ties(original).unwrap();
        assert_eq!(recovered.ties.len(), 1);
        assert_eq!(recovered.assignments.len(), 2);
    }
}
