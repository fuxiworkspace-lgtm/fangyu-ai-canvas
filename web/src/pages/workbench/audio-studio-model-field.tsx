import { ModelPicker } from "@/components/model-picker";
import { formatCredits } from "@/constant/credits";
import { modelOptionName, resolveModelChannel, type AiConfig } from "@/stores/use-config-store";

type AudioStudioModelFieldProps = {
    config: AiConfig;
    models: string[];
    value: string;
    capability: "audio" | "text";
    label: string;
    busy: boolean;
    quote?: { amountMicrocredits: number; estimated: boolean };
    onChange: (model: string) => void;
};

export function AudioStudioModelField({ config, models, value, capability, label, busy, quote, onChange }: AudioStudioModelFieldProps) {
    const detail = value ? resolveModelChannel(config, value).modelCosts?.find((item) => item.model === modelOptionName(value)) : undefined;
    return (
        <fieldset className="fz-audio-model-field" disabled={busy}>
            <legend className="fz-audio-caption">
                {label}
                {quote && (
                    <small>
                        {quote.estimated ? "预估" : "本次"} {formatCredits(quote.amountMicrocredits)} 积分
                    </small>
                )}
            </legend>
            <ModelPicker
                config={config}
                capability={capability}
                value={value}
                modelFilter={(option) => models.includes(option)}
                onChange={onChange}
                placeholder={models.length ? "选择" + label : "暂无可用的" + label}
                className="creation-model-picker fz-audio-model-trigger"
                fullWidth
                showOptionPrices
                showSelectedPrice={false}
            />
            {detail?.description && <small className="fz-audio-model-description">{detail.description}</small>}
        </fieldset>
    );
}
