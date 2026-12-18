use super::*;

fn brief() -> Brief {
    Brief {
        provider: ChatProvider::DeepSeek,
        mode: Mode::Wireframe,
        width: 390,
        prompt: "Confirm booking".into(),
        image: None,
    }
}

#[test]
fn briefs_accept_only_bounded_prompts_widths_and_inline_jpegs() {
    let mut input = brief();
    assert!(input.validate().is_ok());
    input.image = Some(format!(
        "data:image/jpeg;base64,{}",
        STANDARD.encode(b"\xff\xd8\xffabc\xff\xd9")
    ));
    assert!(input.validate().is_ok());
    for invalid in [
        "https://example.test/image.jpg",
        "data:image/png;base64,abcd",
        "data:image/jpeg;base64,abcd",
    ] {
        input.image = Some(invalid.into());
        assert!(input.validate().is_err());
    }
    input.image = Some(format!("data:image/jpeg;base64,{}", "a".repeat(180_000)));
    assert!(input.validate().is_err());
    for prompt in [" ".to_owned(), "x\0".to_owned(), "🙂".repeat(2001)] {
        assert!(Brief { prompt, ..brief() }.validate().is_err());
    }
    for width in [0, 239, 1921, u16::MAX] {
        assert!(Brief { width, ..brief() }.validate().is_err());
    }
    let mut input =
        json!({"mode":"wireframe", "prompt":"hello", "provider":"deepseek", "width":640});
    assert!(serde_json::from_value::<Brief>(input.clone()).is_ok());
    input["model"] = json!("another-model");
    assert!(serde_json::from_value::<Brief>(input).is_err());
}

#[test]
fn chat_routes_reject_other_providers_before_generating_anything() {
    for provider in ["openai", "gpt-image-2.6-sunburst", "other"] {
        let request = json!({"provider":provider,"prompt":"Make an illustration"});
        assert!(serde_json::from_value::<MotionBrief>(request.clone()).is_err());
        assert!(serde_json::from_value::<make::Request>(request.clone()).is_err());
        for mode in ["wireframe", "design"] {
            let mut brief = request.clone();
            brief["mode"] = json!(mode);
            brief["width"] = json!(390);
            assert!(serde_json::from_value::<Brief>(brief).is_err());
        }
    }
}

#[test]
fn rolling_limits_bound_each_workspace_and_all_tenants() {
    let start = Instant::now();
    let tenant = Uuid::new_v4();
    let mut local = Budget::default();
    for minute in 0..10 {
        let now = start + Duration::from_secs(minute * 60);
        for _ in 0..6 {
            local.reserve(tenant, now).unwrap();
        }
        assert!(local.reserve(tenant, now).is_err());
        local.reserve(Uuid::new_v4(), now).unwrap();
    }
    assert!(
        local
            .reserve(tenant, start + Duration::from_secs(3600))
            .is_err()
    );
    local
        .reserve(tenant, start + Duration::from_secs(86_400))
        .unwrap();
    let mut global = Budget::default();
    for minute in 0..15 {
        let now = start + Duration::from_secs(minute * 60);
        for _ in 0..20 {
            global.reserve(Uuid::new_v4(), now).unwrap();
        }
        assert!(global.reserve(Uuid::new_v4(), now).is_err());
    }
    assert!(
        global
            .reserve(tenant, start + Duration::from_secs(3600))
            .is_err()
    );
    global
        .reserve(tenant, start + Duration::from_secs(86_400))
        .unwrap();
}

fn response(content: Value, reason: &str) -> Vec<u8> {
    json!({
        "choices":[{"finish_reason": reason,"message": {"content":content.to_string()}}]
    })
    .to_string()
    .into_bytes()
}

#[test]
fn provider_output_is_reduced_to_bounded_drawing_primitives() {
    let input = json!({
        "name":"\u{202e}Sign in", "height":500, "background":"red",
        "layers":[
            {"id":"unknown", "kind":"rect", "x":-20, "y":10, "w":9999, "h":40, "fill":"#1F62F4",
             "image":"remote", "link":"url", "radius":999, "text":"ignored"},
            {"kind":"text", "x":14.1, "y":20, "w":120, "h":50, "fill":"invalid",
             "text":"Join\u{0} now", "size":2000, "bold":10, "locked":true},
            {"kind":"script"}, {"kind":"image"}, {"kind":"line"}
        ]
    });
    let output = json!(layout::draft(&response(input.clone(), "stop"), 390).unwrap());
    assert_eq!(
        output,
        json!({
            "name":"Sign in", "height":500, "background":"#FFFFFF",
            "layers":[
                {"name":"Shape","kind":"rect","x":0.0,"y":10.0,"w":390.0,"h":40.0,"fill":"#1F62F4","radius":20.0},
                {"name":"Text","kind":"text","x":14.0,"y":20.0,"w":120.0,"h":50.0,"fill":"#172033","text":"Join now","size":144.0,"bold":100.0}
            ]
        })
    );
    assert!(layout::draft(&response(input.clone(), "length"), 390).is_err());
    let mut invalid = input;
    invalid["layers"] = json!([]);
    assert!(layout::draft(&response(invalid.clone(), "stop"), 390).is_err());
    invalid["layers"] = json!(vec![Value::Null; 65]);
    assert!(layout::draft(&response(invalid, "stop"), 390).is_err());
}
