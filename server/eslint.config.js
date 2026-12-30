export default [
	{
		files: ["src/**/*.js", "test/**/*.js"],
		languageOptions: {
			ecmaVersion: "latest",
			sourceType: "module",
			globals: {
				AbortController: "readonly",
				AbortSignal: "readonly",
				Buffer: "readonly",
				Blob: "readonly",
				FormData: "readonly",
				console: "readonly",
				fetch: "readonly",
				setTimeout: "readonly",
				process: "readonly",
			},
		},
		rules: {
			"no-undef": "error",
			"no-unused-vars": [
				"error",
				{
					argsIgnorePattern: "^_",
				},
			],
		},
	},
];
