use serde::Serialize;

use crate::ssh::{Machine, SshError};

const SNAPSHOT: &str = r#"
export LC_ALL=C
kind=$(uname -s)
printf 'os\t%s\narch\t%s\ncores\t%s\n' "$(uname -sr)" "$(uname -m)" "$(getconf _NPROCESSORS_ONLN 2>/dev/null)"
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
    if output=$(nvidia-smi --query-gpu=index,name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null); then
        printf '%s\n' "$output" | awk 'NF {print "nvidia\t" $0}'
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
}

fn parse_nvidia(value: &str) -> Option<Gpu> {
    let (index, rest) = value.split_once(',')?;
    let mut fields = rest.rsplitn(5, ',').map(str::trim);
    let temperature = fields.next()?.parse().ok();
    let memory_total = fields.next()?.parse().ok();
    let memory_used = fields.next()?.parse().ok();
    let utilization = fields.next()?.parse().ok();
    let name = fields.next()?.to_owned();
    Some(Gpu {
        name,
        index: index.trim().parse().ok(),
        utilization,
        memory_used,
        memory_total,
        temperature,
        ..Gpu::default()
    })
}

fn parse_snapshot(output: &str) -> MachineStatus {
    let mut status = MachineStatus::default();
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
            "nvidia" => status.gpus.extend(parse_nvidia(value)),
            "gpu" => status.gpus.push(Gpu {
                name: value.to_owned(),
                ..Gpu::default()
            }),
            "gpu-cores" => {
                if let Some(gpu) = status.gpus.last_mut() {
                    gpu.cores = value.parse().ok();
                }
            }
            "gpu-note" => status.gpu_note = Some(value.to_owned()),
            _ => {}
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
}
