use super::*;

fn example() -> Value {
    json!({
        "kind":"tracker","title":"Studio visits","subtitle":"Partner meetings",
        "accent":"#539CE2","action":"Add visit",
        "fields":[
            {"id":"visit","type":"text","label":"Visit","required":true,"options":[]},
            {"id":"stage","type":"select","label":"Stage","required":true,"options":["Draft","Ready"]},
            {"id":"due","type":"date","label":"Date"},
            {"id":"done","type":"checkbox","label":"Done"},
            {"id":"hours","type":"number","label":"Time"}
        ],
        "records":[{"visit":"Test","stage":"Draft","due":"2028-02-29","hours":"1.25"}],
        "formula":"","resultLabel":""
    })
}

fn response(app: &Value, reason: &str) -> Vec<u8> {
    json!({"choices":[{"finish_reason":reason,"message":{"content":app.to_string()}}]})
        .to_string()
        .into_bytes()
}

fn draft(app: &Value) -> Result<Value> {
    Ok(json!(parse(&response(app, "stop"))?))
}

#[test]
fn refinements_and_provider_outputs_share_the_whitelist() {
    let mut input = example();
    input["url"] = json!("secret-marker");
    input["fields"][0]["onChange"] = json!("secret-marker");
    input["records"][0]["other"] = json!("secret-marker");
    input["records"][0]["hours"] = json!(3.5);
    let output = draft(&input).unwrap();
    assert!(!output.to_string().contains("secret-marker"));
    assert_eq!(output["records"][0]["done"], "false");
    assert_eq!(output["records"][0]["hours"], "3.5");
    assert_eq!(output["fields"][2]["options"], json!([]));
    let brief = Request {
        provider: ChatProvider::DeepSeek,
        prompt: "  Add a cost field  ".into(),
        current: Some(input),
        image: Some("data:image/jpeg;base64,/9j/Adn/2Q==".into()),
    };
    let body = payload(brief).unwrap();
    let content = &body["messages"][1]["content"];
    let user: Value = serde_json::from_str(content[0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(user, json!({"request":"Add a cost field","current":output}));
    assert_eq!(
        content[1]["image_url"]["url"],
        "data:image/jpeg;base64,/9j/Adn/2Q=="
    );
    assert_eq!(body["model"], "deepseek-flash");
    assert_eq!(body["max_tokens"], 393_216);
    assert!(body.get("tools").is_none());
}

#[test]
fn unsafe_or_ambiguous_specs_are_discarded() {
    let source = example();
    for (path, value) in [
        ("/kind", json!("html")),
        ("/title", json!("🙂".repeat(81))),
        ("/subtitle", json!("<button>click</button>")),
        ("/action", json!("https://example.test")),
        ("/accent", json!("black")),
        ("/fields", json!([])),
        ("/fields", json!(vec![source["fields"][0].clone(); 9])),
        ("/fields/0/id", json!("constructor")),
        ("/fields/0/id", json!("__proto__")),
        ("/fields/0/id", json!("done")),
        ("/fields/0/id", json!("accessToken")),
        ("/fields/0/label", json!("Enter your password")),
        ("/fields/0/type", json!("iframe")),
        ("/fields/1/options", json!(["Draft", " Draft "])),
        ("/fields/1/options", json!(["Draft"])),
        ("/records", json!(vec![json!({}); 25])),
        ("/records/0/due", json!("2027-02-29")),
        ("/records/0/stage", json!("Unknown")),
        ("/records/0/visit", json!("a".repeat(161))),
        ("/records/0/visit", json!("javascript:alert(1)")),
        ("/records/0/hours", json!("1e7")),
    ] {
        let mut app = source.clone();
        *app.pointer_mut(path).unwrap() = value;
        assert_eq!(
            draft(&app).unwrap_err().0,
            StatusCode::BAD_GATEWAY,
            "{path}"
        );
    }
    assert!(parse(&response(&source, "length")).is_err());
    assert!(parse(b"not a reply").is_err());
    let mut form = source;
    form["kind"] = json!("form");
    form["title"] = json!("🙂".repeat(80));
    form["records"] = json!([]);
    assert!(draft(&form).is_ok());
}

#[test]
fn formulas_must_use_numeric_fields_and_bounded_decimal_arithmetic() {
    let mut app = example();
    app["kind"] = json!("calculator");
    app["resultLabel"] = json!("Estimated cost");
    for good in [
        "hours",
        "-(hours * 5.25) / (1 + .5)",
        "2. * hours",
        "((((((((hours))))))))",
    ] {
        app["formula"] = json!(good);
        assert_eq!(draft(&app).unwrap()["formula"], good);
    }
    for bad in [
        "",
        "1 + 2",
        "stage + hours",
        "hours * missing",
        "hours ** 2",
        "hours(3)",
        "hours /",
        "hours 2",
        "2hours",
        "(((((((((hours)))))))))",
        "hours + ()",
        "hours * .",
        "hours + 1e5",
        "hours * 1000000000001",
        "hours.toString()",
        "hours\n+ 3",
        "Math.abs(hours)",
        "hours * URL('')",
    ] {
        app["formula"] = json!(bad);
        assert!(draft(&app).is_err(), "{bad}");
    }
}

#[test]
fn invalid_inputs_are_rejected_before_provider_access() {
    let make = || Request {
        provider: ChatProvider::DeepSeek,
        prompt: "Build an intake form".into(),
        current: None,
        image: None,
    };
    let request = payload(make()).unwrap();
    assert_eq!(request["model"], "deepseek-flash");
    assert!(request["messages"][1]["content"].is_string());
    for invalid in [
        Request {
            prompt: " ".into(),
            ..make()
        },
        Request {
            prompt: "x".repeat(2001),
            ..make()
        },
        Request {
            image: Some("https://example.test/ref.jpg".into()),
            ..make()
        },
        Request {
            current: Some(json!({"item":"x"})),
            ..make()
        },
    ] {
        assert_eq!(
            payload(invalid).unwrap_err().0,
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }
    assert!(
        serde_json::from_value::<Request>(
            json!({"provider":"deepseek","prompt":"test","model":"other"})
        )
        .is_err()
    );
}
