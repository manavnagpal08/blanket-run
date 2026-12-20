import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SignInForm } from "./SignInForm";

describe("SignInForm", () => {
  it("labels credentials and explains how demo accounts work", () => {
    const html = renderToStaticMarkup(createElement(SignInForm, { email: "", password: "", onEmailChange: () => {}, onPasswordChange: () => {}, onSubmit: () => {}, submitting: false }));
    expect(html).toContain("Email address");
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
    expect(html).toContain("Show password");
    expect(html).toContain("fill its email");
    expect(html).toContain("password supplied separately");
  });
});
