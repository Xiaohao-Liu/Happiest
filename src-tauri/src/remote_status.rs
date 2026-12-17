use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::ssh::{Machine, SshError};

const SNAPSHOT: &str = r#"
export LC_ALL=C
kind=$(uname -s)
me=$(id -un 2>/dev/null)
printf 'os\t%s\narch\t%s\ncores\t%s\n' "$(uname -sr)" "$(uname -m)" "$(getconf _NPROCESSORS_ONLN 2>/dev/null)"
if [ -n "$me" ]; then printf 'me\t%s\n' "$me"; fi
case "$kind" in
Linux)
    awk '{printf "uptime\t%d\n", $1}' /proc/uptime 2>/dev/null
    awk '{printf "load\t%s\n", $1}' /proc/loadavg 2>/dev/null
    awk '/^MemTotal:/ {total=$2} /^MemAvailable:/ {available=$2; found=1} END {if (total) printf "memory\t%.0f\t%s\n", total*1024, (found ? sprintf("%.0f", (total-available)*1024) : "")}' /proc/meminfo 2>/dev/null
    ;;
Darwin)
    boot=$(sysctl -n kern.boottime 2>/dev/null | awk '{gsub(/,/, "", $4); print $4}')
    if [ -n "$boot" ]; then printf 'uptime\t%s\n' "$(( $(date +%s) - boot ))"; fi
    sysctl -n vm.loadavg 2>/dev/null | awk '{printf "load\t%s\n", $2}'
    printf 'memory\t%s\n' "$(sysctl -n hw.memsize 2>/dev/null)"
    ;;
esac
if command -v nvidia-smi >/dev/null 2>&1; then
    if output=$(nvidia-smi --query-gpu=index,uuid,name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null); then
        printf '%s\n' "$output" | awk 'NF {print "nvidia\t" $0}'
        if apps=$(nvidia-smi --query-compute-apps=gpu_uuid,pid,used_memory,process_name --format=csv,noheader,nounits 2>/dev/null); then
            printf '%s\n' "$apps" | awk 'NF {print "gpu-app\t" $0}'
            gpu_pids=$(printf '%s\n' "$apps" | awk -F',' 'NF >= 2 {gsub(/^[[:space:]]+|[[:space:]]+$/, "", $2); if ($2 ~ /^[0-9]+$/) printf "%s ", $2}')
            if [ -n "$gpu_pids" ] && [ -n "$me" ]; then
                pid_isolated=0
                for p in $gpu_pids; do
                    if [ ! -d "/proc/$p" ]; then
                        pid_isolated=1
                        break
                    fi
                done
                if [ "$pid_isolated" = 1 ]; then
                    printf 'gpu-pid-isolated\t1\n'
                fi
                if command -v tmux >/dev/null 2>&1; then
                    "${HAPPIEST_TMUX:-tmux}" -L happiest-prototype list-panes -a -F '#{session_name} #{pane_pid}' 2>/dev/null | awk 'NF >= 2 && $2 ~ /^[0-9]+$/ {print "tmux-pane\t" $1 "\t" $2}'
                fi
                (ps -eo user:64=,pid=,ppid=,args= 2>/dev/null || ps -eo user=,pid=,ppid=,args= 2>/dev/null) | awk -v me="$me" -v pids=" $gpu_pids " '
                    $1 == me && $2 ~ /^[0-9]+$/ && $3 ~ /^[0-9]+$/ {
                        pid = $2; ppid = $3;
                        if (index(pids, " " pid " ") > 0) {
                            sub(/^[[:space:]]*[^[:space:]]+[[:space:]]+[0-9]+[[:space:]]+[0-9]+[[:space:]]*/, "");
                            gsub(/[\t\r\n]/, " ");
                            printf "ps-mine\t%s\t%s\t%.200s\n", pid, ppid, $0;
                        } else {
                            printf "ps-link\t%s\t%s\n", pid, ppid;
                        }
                    }
                '
                if [ "$pid_isolated" = 1 ] && [ -d /proc ]; then
                    for pid in $(ps -u "$me" -o pid= 2>/dev/null); do
                        [ -r "/proc/$pid/fd" ] || continue
                        devs=$(ls -l "/proc/$pid/fd" 2>/dev/null | awk '/\/dev\/nvidia[0-9]+$/ {sub(/^.*\/dev\/nvidia/, ""); if (!seen[$0]++) printf "%s ", $0}')
                        [ -n "$devs" ] || continue
                        ppid=$(awk '/^PPid:/ {print $2; exit}' "/proc/$pid/status" 2>/dev/null)
                        args=$(tr '\0\t\r\n' '    ' < "/proc/$pid/cmdline" 2>/dev/null | cut -c1-200)
                        for dev in $devs; do
                            printf 'gpu-fd-mine\t%s\t%s\t%s\t%s\n' "$dev" "$pid" "${ppid:-0}" "$args"
                        done
                    done
                fi
            fi
        else
            printf 'gpu-apps-unsupported\t1\n'
        fi
    else
        printf 'gpu-note\tNVIDIA 驱动未返回监控数据。\n'
    fi
elif [ "$kind" = Darwin ] && command -v system_profiler >/dev/null 2>&1; then
    system_profiler SPDisplaysDataType -detailLevel mini 2>/dev/null | awk -F': ' '/Chipset Model: / {printf "gpu\t%s\n", $2} /Total Number of Cores: / {printf "gpu-cores\t%s\n", $2}'
    printf 'gpu-note\tmacOS 显示 GPU 型号。当前连接无法读取实时利用率、显存或温度。\n'
elif command -v lspci >/dev/null 2>&1; then
    lspci 2>/dev/null | awk '/VGA compatible controller:|3D controller:|Display controller:/ {sub(/^[^[:space:]]+[[:space:]]+[^:]+:[[:space:]]+/, ""); printf "gpu\t%s\n", $0}'
    printf 'gpu-note\t该机器未提供 NVIDIA 实时监控数据。\n'
else
    printf 'gpu-note\t未发现 GPU 监控工具。\n'
fi
"#;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MachineStatus {
    os: String,
    arch: String,
    cores: Option<u32>,
    uptime: Option<u64>,
    load: Option<f32>,
    memory_total: Option<u64>,
    memory_used: Option<u64>,
    gpus: Vec<Gpu>,
    gpu_note: Option<String>,
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct GpuProcess {
    pid: u32,
    memory: Option<u64>,
    name: String,
    session_id: Option<String>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Gpu {
    name: String,
    cores: Option<u32>,
    index: Option<u32>,
    utilization: Option<u32>,
    memory_used: Option<u64>,
    memory_total: Option<u64>,
    temperature: Option<i32>,
    mine: Vec<GpuProcess>,
    mine_memory: u64,
    others_count: u32,
    others_memory: u64,
}

struct RawGpuApp {
    gpu_uuid: String,
    pid: u32,
    memory: Option<u64>,
    process_name: String,
}

fn parse_nvidia(value: &str) -> Option<(Option<String>, Gpu)> {
    let (index, rest) = value.split_once(',')?;
    let (uuid, rest) = match rest.split_once(',') {
        Some((candidate, tail))
            if candidate.trim().starts_with("GPU-") || candidate.trim().starts_with("MIG-") =>
        {
            (Some(candidate.trim().to_owned()), tail)
        }
        _ => (None, rest),
    };
    let mut fields = rest.rsplitn(5, ',').map(str::trim);
    let temperature = fields.next()?.parse().ok();
    let memory_total = fields.next()?.parse().ok();
    let memory_used = fields.next()?.parse().ok();
    let utilization = fields.next()?.parse().ok();
    let name = fields.next()?.to_owned();
    Some((
        uuid,
        Gpu {
            name,
            index: index.trim().parse().ok(),
            utilization,
            memory_used,
            memory_total,
            temperature,
            ..Gpu::default()
        },
    ))
}

fn parse_gpu_app(value: &str) -> Option<RawGpuApp> {
    let (gpu_uuid, rest) = value.split_once(',')?;
    let (pid_str, rest) = rest.split_once(',')?;
    let (mem_str, process_name) = rest.split_once(',')?;
    let pid = pid_str.trim().parse().ok()?;
    let memory = mem_str.trim().parse().ok();
    Some(RawGpuApp {
        gpu_uuid: gpu_uuid.trim().to_owned(),
        pid,
        memory,
        process_name: process_name.trim().to_owned(),
    })
}

fn sanitize_text(input: &str, max_chars: usize) -> String {
    let mut out = String::new();
    let mut prev_space = true;
    for ch in input.chars() {
        let mapped = if ch.is_control() || ch.is_whitespace() {
            ' '
        } else {
            ch
        };
        if mapped == ' ' {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(mapped);
            prev_space = false;
        }
    }
    let trimmed = out.trim();
    if trimmed.chars().count() <= max_chars {
        return trimmed.to_owned();
    }
    let mut truncated: String = trimmed.chars().take(max_chars.saturating_sub(1)).collect();
    truncated.push('…');
    truncated
}

fn format_process_name(ps_args: Option<&str>, smi_name: &str) -> String {
    let raw = ps_args
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let s = smi_name.trim();
            if s.is_empty() || s == "[Not Found]" || s == "[N/A]" || s == "N/A" {
                None
            } else {
                Some(s)
            }
        })
        .unwrap_or("unknown");
    let clean = sanitize_text(raw, 200);
    let shortened = match clean.split_once(' ') {
        Some((exe, rest)) => {
            let base = exe.rsplit('/').next().filter(|s| !s.is_empty()).unwrap_or(exe);
            format!("{base} {rest}")
        }
        None => clean
            .rsplit('/')
            .next()
            .filter(|s| !s.is_empty())
            .unwrap_or(&clean)
            .to_owned(),
    };
    sanitize_text(&shortened, 72)
}

fn resolve_session(
    pid: u32,
    parents: &HashMap<u32, u32>,
    pane_sessions: &HashMap<u32, String>,
) -> Option<String> {
    let mut current = pid;
    let mut visited = HashSet::new();
    for _ in 0..64 {
        if let Some(session) = pane_sessions.get(&current) {
            return Some(session.clone());
        }
        if !visited.insert(current) {
            break;
        }
        match parents.get(&current).copied() {
            Some(ppid) if ppid > 0 && ppid != current => current = ppid,
            _ => break,
        }
    }
    None
}

fn parse_snapshot(output: &str) -> MachineStatus {
    let mut status = MachineStatus::default();
    let mut uuid_to_gpu: HashMap<String, usize> = HashMap::new();
    let mut index_to_gpu: HashMap<u32, usize> = HashMap::new();
    let mut raw_apps: Vec<RawGpuApp> = Vec::new();
    let mut fd_apps: Vec<(u32, u32, String)> = Vec::new();
    let mut my_args: HashMap<u32, String> = HashMap::new();
    let mut parents: HashMap<u32, u32> = HashMap::new();
    let mut pane_sessions: HashMap<u32, String> = HashMap::new();
    let mut apps_unsupported = false;
    let mut pid_isolated = false;
    let mut saw_nvidia = false;

    for line in output.lines() {
        let Some((kind, value)) = line.split_once('\t') else {
            continue;
        };
        match kind {
            "os" => status.os = value.to_owned(),
            "arch" => status.arch = value.to_owned(),
            "cores" => status.cores = value.parse().ok(),
            "uptime" => status.uptime = value.parse().ok(),
            "load" => status.load = value.parse().ok(),
            "memory" => {
                let (total, used) = value.split_once('\t').unwrap_or((value, ""));
                status.memory_total = total.parse().ok();
                status.memory_used = used.parse().ok();
            }
            "nvidia" => {
                if let Some((uuid, gpu)) = parse_nvidia(value) {
                    saw_nvidia = true;
                    let idx = status.gpus.len();
                    if let Some(gpu_index) = gpu.index {
                        index_to_gpu.insert(gpu_index, idx);
                    }
                    status.gpus.push(gpu);
                    if let Some(uuid) = uuid {
                        uuid_to_gpu.insert(uuid, idx);
                    }
                }
            }
            "gpu" => status.gpus.push(Gpu {
                name: value.to_owned(),
                ..Gpu::default()
            }),
            "gpu-cores" => {
                if let Some(gpu) = status.gpus.last_mut() {
                    gpu.cores = value.parse().ok();
                }
            }
            "gpu-app" => {
                if let Some(app) = parse_gpu_app(value) {
                    raw_apps.push(app);
                }
            }
            "gpu-apps-unsupported" => apps_unsupported = true,
            "gpu-pid-isolated" => pid_isolated = true,
            "gpu-fd-mine" => {
                let mut parts = value.splitn(4, '\t');
                if let (Some(dev_str), Some(pid_str), Some(ppid_str), Some(args)) =
                    (parts.next(), parts.next(), parts.next(), parts.next())
                {
                    if let (Ok(dev), Ok(pid), Ok(ppid)) = (
                        dev_str.trim().parse::<u32>(),
                        pid_str.trim().parse::<u32>(),
                        ppid_str.trim().parse::<u32>(),
                    ) {
                        if ppid > 0 {
                            parents.insert(pid, ppid);
                        }
                        fd_apps.push((dev, pid, args.to_owned()));
                    }
                }
            }
            "tmux-pane" => {
                if let Some((session, pid_str)) = value.split_once('\t') {
                    if let Ok(pid) = pid_str.trim().parse::<u32>() {
                        let session = sanitize_text(session, 128);
                        if !session.is_empty() {
                            pane_sessions.insert(pid, session);
                        }
                    }
                }
            }
            "ps-mine" => {
                let mut parts = value.splitn(3, '\t');
                if let (Some(pid_str), Some(ppid_str), Some(args)) =
                    (parts.next(), parts.next(), parts.next())
                {
                    if let (Ok(pid), Ok(ppid)) =
                        (pid_str.trim().parse::<u32>(), ppid_str.trim().parse::<u32>())
                    {
                        parents.insert(pid, ppid);
                        my_args.insert(pid, args.to_owned());
                    }
                }
            }
            "ps-link" => {
                if let Some((pid_str, ppid_str)) = value.split_once('\t') {
                    if let (Ok(pid), Ok(ppid)) =
                        (pid_str.trim().parse::<u32>(), ppid_str.trim().parse::<u32>())
                    {
                        parents.insert(pid, ppid);
                    }
                }
            }
            "gpu-note" => status.gpu_note = Some(value.to_owned()),
            _ => {}
        }
    }

    for app in raw_apps {
        let Some(&gpu_idx) = uuid_to_gpu.get(&app.gpu_uuid) else {
            continue;
        };
        let gpu = &mut status.gpus[gpu_idx];
        if let Some(args) = my_args.get(&app.pid) {
            let mem = app.memory.unwrap_or(0);
            gpu.mine_memory = gpu.mine_memory.saturating_add(mem);
            gpu.mine.push(GpuProcess {
                pid: app.pid,
                memory: app.memory,
                name: format_process_name(Some(args), &app.process_name),
                session_id: resolve_session(app.pid, &parents, &pane_sessions),
            });
        } else {
            gpu.others_count = gpu.others_count.saturating_add(1);
            gpu.others_memory = gpu.others_memory.saturating_add(app.memory.unwrap_or(0));
        }
    }

    let mut fd_matched = false;
    for (dev_index, pid, args) in fd_apps {
        let Some(&gpu_idx) = index_to_gpu.get(&dev_index) else {
            continue;
        };
        let gpu = &mut status.gpus[gpu_idx];
        let active = gpu.memory_used.unwrap_or(0) >= 128 || gpu.utilization.unwrap_or(0) > 0;
        if !active || gpu.mine.iter().any(|proc| proc.pid == pid) {
            continue;
        }
        fd_matched = true;
        gpu.mine.push(GpuProcess {
            pid,
            memory: None,
            name: format_process_name(Some(&args), ""),
            session_id: resolve_session(pid, &parents, &pane_sessions),
        });
    }

    for gpu in &mut status.gpus {
        gpu.mine.sort_by(|a, b| {
            b.memory
                .unwrap_or(0)
                .cmp(&a.memory.unwrap_or(0))
                .then_with(|| a.pid.cmp(&b.pid))
        });
    }

    if saw_nvidia && status.gpu_note.is_none() {
        if apps_unsupported {
            status.gpu_note = Some("当前 NVIDIA 驱动不支持查询 GPU 进程占用。".to_owned());
        } else if pid_isolated {
            status.gpu_note = Some(if fd_matched {
                "当前处于容器 PID 隔离环境，已通过设备句柄识别你的 GPU 进程（单进程显存由宿主机汇总显示）。"
                    .to_owned()
            } else {
                "当前处于容器 PID 隔离环境，nvidia-smi 返回的是宿主机 PID；本容器内未检测到你的活跃 GPU 进程。"
                    .to_owned()
            });
        } else if status
            .gpus
            .iter()
            .any(|gpu| gpu.memory_used.unwrap_or(0) >= 512 && gpu.mine.is_empty() && gpu.others_count == 0)
        {
            status.gpu_note = Some(
                "部分 GPU 显存占用来自容器或隔离的进程命名空间，当前环境无法列出全部进程。"
                    .to_owned(),
            );
        }
    }

    status
}

pub async fn status(machine: &Machine) -> Result<MachineStatus, SshError> {
    let output = machine.capture(SNAPSHOT.to_owned()).await?;
    Ok(parse_snapshot(&output))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gpu_metrics_preserve_unknown_values_and_gpu_names() {
        let status = parse_snapshot("memory\t10000\t4000\nnvidia\t0, NVIDIA Test, 27, 510, 24000, 62\nnvidia\t1, NVIDIA Model, Variant, N/A, 0, 8192, N/A");
        assert_eq!(status.memory_used, Some(4000));
        assert_eq!(status.gpus[0].utilization, Some(27));
        assert_eq!(status.gpus[0].temperature, Some(62));
        assert_eq!(status.gpus[1].name, "NVIDIA Model, Variant");
        assert_eq!(status.gpus[1].utilization, None);
        assert_eq!(status.gpus[1].memory_used, Some(0));
    }

    #[test]
    fn gpu_ownership_separates_mine_others_hidden_and_links_happiest_sessions() {
        let sample = "\
me\tliuxiaohao
nvidia\t0, GPU-aaaa-0000, NVIDIA H100 80GB HBM3, 85, 22000, 81559, 52
nvidia\t1, GPU-bbbb-1111, NVIDIA H100 80GB HBM3, 40, 12400, 81559, 44
gpu-app\tGPU-aaaa-0000, 3001, 14000, /home/liuxiaohao/.venv/bin/python
gpu-app\tGPU-aaaa-0000, 3002, 4000, [Not Found]
gpu-app\tGPU-aaaa-0000, 4001, 4000, [Not Found]
gpu-app\tGPU-bbbb-1111, 5001, 8000, /usr/bin/python3
gpu-app\tGPU-bbbb-1111, 5002, 4400, [Not Found]
tmux-pane\tclaude-11111111-2222-4333-8444-555555555555\t2000
ps-link\t2000\t1000
ps-link\t2500\t2000
ps-mine\t3001\t2500\t/home/liuxiaohao/proj/.venv/bin/python train.py --lr\x1b[31m1e-4\x07 --epochs 100
ps-mine\t3002\t1\t/usr/bin/python3 eval.py --batch-size 64 --checkpoint /very/long/path/to/checkpoint/model_final_step_100000.pt
";
        let status = parse_snapshot(sample);
        assert_eq!(status.gpus.len(), 2);

        // GPU 0: 2 of mine (3001 linked to Happiest session, 3002 standalone), 1 other (4001 invisible/other user)
        let g0 = &status.gpus[0];
        assert_eq!(g0.mine.len(), 2);
        assert_eq!(g0.mine_memory, 18000);
        assert_eq!(g0.others_count, 1);
        assert_eq!(g0.others_memory, 4000);

        assert_eq!(g0.mine[0].pid, 3001);
        assert_eq!(g0.mine[0].memory, Some(14000));
        assert_eq!(
            g0.mine[0].session_id.as_deref(),
            Some("claude-11111111-2222-4333-8444-555555555555")
        );
        assert!(g0.mine[0].name.starts_with("python train.py"));
        assert!(!g0.mine[0].name.chars().any(char::is_control));

        assert_eq!(g0.mine[1].pid, 3002);
        assert_eq!(g0.mine[1].memory, Some(4000));
        assert_eq!(g0.mine[1].session_id, None);
        assert!(g0.mine[1].name.chars().count() <= 72);
        assert!(g0.mine[1].name.ends_with('…'));

        // GPU 1: 0 of mine, 2 others (5001 + 5002), no leaked usernames or commands
        let g1 = &status.gpus[1];
        assert!(g1.mine.is_empty());
        assert_eq!(g1.mine_memory, 0);
        assert_eq!(g1.others_count, 2);
        assert_eq!(g1.others_memory, 12400);
        assert_eq!(status.gpu_note, None);
    }

    #[test]
    fn gpu_notes_handle_unsupported_compute_apps_container_isolation_and_no_gpu() {
        let unsupported = parse_snapshot(
            "nvidia\t0, GPU-aaaa-0000, NVIDIA T4, 10, 1024, 15360, 40\ngpu-apps-unsupported\t1\n",
        );
        assert_eq!(
            unsupported.gpu_note.as_deref(),
            Some("当前 NVIDIA 驱动不支持查询 GPU 进程占用。")
        );

        let container = parse_snapshot(
            "nvidia\t0, GPU-aaaa-0000, NVIDIA A100-SXM4-40GB, 90, 29805, 40960, 52\n",
        );
        assert_eq!(
            container.gpu_note.as_deref(),
            Some("部分 GPU 显存占用来自容器或隔离的进程命名空间，当前环境无法列出全部进程。")
        );

        let no_gpu = parse_snapshot("os\tLinux 6.8\narch\tx86_64\ngpu-note\t未发现 GPU 监控工具。\n");
        assert!(no_gpu.gpus.is_empty());
        assert_eq!(no_gpu.gpu_note.as_deref(), Some("未发现 GPU 监控工具。"));

        // Container PID namespace isolation (like IDS): host PIDs not in /proc, fallback via /dev/nvidia* FDs
        let isolated = parse_snapshot(
            "\
me\tliuxiaohao
nvidia\t0, GPU-aaaa-0000, NVIDIA H100 80GB HBM3, 92, 20250, 81559, 48
nvidia\t1, GPU-bbbb-1111, NVIDIA H100 80GB HBM3, 0, 0, 81559, 32
gpu-app\tGPU-aaaa-0000, 3764280, 20250, [Not Found]
gpu-pid-isolated\t1
tmux-pane\tclaude-aaaa-bbbb\t1000
ps-link\t1000\t1
gpu-fd-mine\t0\t1200\t1000\t/home/liuxiaohao/.venv/bin/python train.py --gpu 0
gpu-fd-mine\t1\t1200\t1000\t/home/liuxiaohao/.venv/bin/python train.py --gpu 0
",
        );
        assert_eq!(isolated.gpus[0].mine.len(), 1);
        assert_eq!(isolated.gpus[0].mine[0].pid, 1200);
        assert_eq!(isolated.gpus[0].mine[0].memory, None);
        assert_eq!(
            isolated.gpus[0].mine[0].session_id.as_deref(),
            Some("claude-aaaa-bbbb")
        );
        // Idle GPU 1 (0 MiB, 0% util) is not falsely counted as occupied by fd fallback.
        assert!(isolated.gpus[1].mine.is_empty());
        assert!(isolated.gpu_note.as_deref().unwrap_or("").contains("设备句柄"));
    }
}
