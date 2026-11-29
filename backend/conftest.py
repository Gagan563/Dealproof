def approve(api, token):
    version = api.get(f"/api/t/{token}").json()["version"]
    return api.post(f"/api/t/{token}/approve", json={"version": version})
